// 墨馆后端 · 报告服务（v2）
// 硬约束：报告只由共享模块 js/assessment/scales.js + js/assessment/report.js 计算，
//        服务端不得自写第二套计分或文案；确定性（同一输入 + 同一 generatedAt 逐字节相同）。
import crypto from 'node:crypto';
import { evaluateAssessment, sanitizeNote } from '../js/assessment/scales.js';
import {
  buildScreeningReport,
  buildJourneyReport,
  reportSummary,
  flattenReportForCsv,
  REPORT_SCHEMA_VERSION,
  REPORT_VERSION
} from '../js/assessment/report.js';
import { EMOTIONS } from '../content/emotions.js';
import { content, contentVersion, SCALE_KEYS, POST_KEYS, sceneIdSet, moodKeySet } from './content.mjs';
import { HttpError } from './http-util.mjs';
import { isPlainObject, readScale, readInk, CLIENT_ID_RE } from './validate.mjs';

export { reportSummary, flattenReportForCsv, REPORT_SCHEMA_VERSION, REPORT_VERSION };

export const REPORT_KINDS = Object.freeze(['screening', 'journey']);
const EMOTION_IDS = new Set(EMOTIONS.map((item) => item.id));
const LINE_ANSWER_KEYS = new Set((content.line?.replies ?? []).map((item) => item.key));
const MAX_RAW_NOTE_LENGTH = 500;

function fail(code, message) {
  return new HttpError(400, code, message);
}

/** 判断一个值是否合法 ISO 时间（返回 canonical ISO 或 null） */
export function canonicalIso(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  return new Date(time).toISOString();
}

/**
 * 解析 clientId：X-Client-Id 头优先（必需或 body 兜底），两处都有必须一致。
 * @param {string|null} headerClientId
 * @param {unknown} bodyClientId
 */
export function resolveClientId(headerClientId, bodyClientId) {
  let bodyId = null;
  if (bodyClientId !== undefined && bodyClientId !== null) {
    if (typeof bodyClientId !== 'string' || !CLIENT_ID_RE.test(bodyClientId)) {
      throw fail('invalid_client_id', 'body.clientId 必须匹配 im_[a-z0-9]{8,32}');
    }
    bodyId = bodyClientId;
  }
  if (headerClientId !== null && headerClientId !== undefined) {
    if (bodyId !== null && bodyId !== headerClientId) {
      throw fail('invalid_client_id', 'X-Client-Id 与 body.clientId 不一致');
    }
    return headerClientId;
  }
  if (bodyId === null) throw fail('invalid_client_id', '缺少 X-Client-Id 请求头');
  return bodyId;
}

/**
 * consent 归一化：缺省 {store:false,research:false}；research 必须 store。
 * v2.1：可选 version 字段（字符串），提供时必须等于服务端 CONSENT_VERSION；不落库。
 * @param {unknown} value
 * @param {{consentVersion?: string}} [options]
 */
export function readConsent(value, { consentVersion = '' } = {}) {
  if (value === undefined || value === null) return { store: false, research: false };
  if (!isPlainObject(value)) throw fail('invalid_consent', 'consent 必须是对象 {store,research}');
  for (const key of Object.keys(value)) {
    if (key !== 'store' && key !== 'research' && key !== 'version') {
      throw fail('invalid_consent', `consent 不允许字段 ${JSON.stringify(key)}`);
    }
  }
  const store = value.store;
  const research = value.research;
  if (store !== undefined && typeof store !== 'boolean') throw fail('invalid_consent', 'consent.store 必须是布尔值');
  if (research !== undefined && typeof research !== 'boolean') throw fail('invalid_consent', 'consent.research 必须是布尔值');
  if (value.version !== undefined) {
    if (typeof value.version !== 'string' || consentVersion.length === 0 || value.version !== consentVersion) {
      throw fail('invalid_consent', 'consent.version 与服务端版本不一致');
    }
  }
  const normalized = { store: store === true, research: research === true };
  if (normalized.research && !normalized.store) throw fail('invalid_consent', 'consent.research=true 时必须 consent.store=true');
  return normalized;
}

/** 备注：只收字符串（其余类型 400），交给 sanitizeNote 清洗并截断到 80 字 */
export function readNote(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw fail('invalid_note', 'note 必须是字符串');
  if (value.length > MAX_RAW_NOTE_LENGTH) throw fail('invalid_note', `note 原始长度不得超过 ${MAX_RAW_NOTE_LENGTH} 字符`);
  return sanitizeNote(value);
}

/** 情绪 id 校验（null / 允许的 6 个状态之一） */
function readEmotionId(value, field, code = 'invalid_emotion') {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !EMOTION_IDS.has(value)) {
    throw fail(code, `${field} 不在 content/emotions.js 的 6 个状态中`);
  }
  return value;
}

/** 可选情绪块 {pre,post}（用于 screening 报告的「心境」段） */
function readEmotionBlock(value) {
  if (value === undefined || value === null) return null;
  if (!isPlainObject(value)) throw fail('invalid_emotion', 'emotion 必须是对象 {pre,post}');
  for (const key of Object.keys(value)) {
    if (key !== 'pre' && key !== 'post') throw fail('invalid_emotion', `emotion 不允许字段 ${JSON.stringify(key)}`);
  }
  const pre = readEmotionId(value.pre, 'emotion.pre');
  const post = readEmotionId(value.post, 'emotion.post');
  if (pre === null && post === null) return null;
  return { pre, post };
}

function readIntRange(value, min, max, field) {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw fail('invalid_journey', `${field} 必须是 ${min}..${max} 的整数`);
  }
  return value;
}

/** screening.payload → 共享模块的 assessment（非法 → 400 invalid_assessment） */
export function validateScreeningPayload(payload) {
  if (!isPlainObject(payload)) throw fail('invalid_assessment', 'payload 必须是对象');
  try {
    return evaluateAssessment(payload);
  } catch (error) {
    const message = error && typeof error.message === 'string' ? error.message : '评估输入不合法';
    throw new HttpError(400, 'invalid_assessment', `invalid_assessment: ${message}`);
  }
}

/** journey.payload → buildJourneyReport 需要的 session（非法 → 400 invalid_journey） */
export function validateJourneyPayload(payload) {
  if (!isPlainObject(payload)) throw fail('invalid_journey', 'payload 必须是对象');
  const sceneId = payload.sceneId;
  if (typeof sceneId !== 'string' || !sceneIdSet.has(sceneId)) {
    throw fail('invalid_journey', 'sceneId 不在 content.scenes 中');
  }
  const scene = Array.isArray(content.scenes) ? content.scenes.find((item) => item && item.id === sceneId) : null;
  const pre = payload.pre === undefined || payload.pre === null ? null : readScale(payload.pre, 'pre', SCALE_KEYS, 'invalid_journey');
  const post = payload.post === undefined || payload.post === null ? null : readScale(payload.post, 'post', POST_KEYS.filter((key) => key !== 'mood'), 'invalid_journey');
  const ink = payload.ink === undefined || payload.ink === null
    ? { strokes: 0, stamps: 0, ms: 0 }
    : readInk(payload.ink, Number.MAX_SAFE_INTEGER, 'ink', 'invalid_journey');
  let lineAnswer = null;
  if (payload.lineAnswer !== undefined && payload.lineAnswer !== null) {
    if (typeof payload.lineAnswer !== 'string' || !LINE_ANSWER_KEYS.has(payload.lineAnswer)) {
      throw fail('invalid_journey', 'lineAnswer 不在 content.line.replies 中');
    }
    lineAnswer = payload.lineAnswer;
  }
  let mood = null;
  if (payload.mood !== undefined && payload.mood !== null) {
    if (typeof payload.mood !== 'string' || !moodKeySet.has(payload.mood)) {
      throw fail('invalid_journey', 'mood 不在 content.post.moods 中');
    }
    mood = payload.mood;
  }
  return {
    sceneId,
    scene: scene ?? null,
    pre: pre ?? undefined,
    post: post ?? undefined,
    emotionPre: readEmotionId(payload.emotionPre, 'emotionPre', 'invalid_journey'),
    emotionPost: readEmotionId(payload.emotionPost, 'emotionPost', 'invalid_journey'),
    valence: readIntRange(payload.valence, 1, 3, 'valence'),
    sleep: readIntRange(payload.sleep, 1, 3, 'sleep'),
    ink,
    lineAnswer,
    mood
  };
}

/**
 * 校验 POST /api/reports 的完整 body。
 * @param {unknown} body
 * @param {{headerClientId: string|null, maxNestedDepth?: number, consentVersion?: string, now?: () => number}} options
 */
export function validateReportRequest(body, { headerClientId = null, maxNestedDepth = 4, consentVersion = '', now = Date.now } = {}) {
  if (!isPlainObject(body)) throw fail('invalid_body', '请求体必须是 JSON 对象');
  const kind = body.kind;
  if (typeof kind !== 'string' || !REPORT_KINDS.includes(kind)) {
    throw fail('invalid_kind', "kind 必须是 'screening' 或 'journey'");
  }
  const clientId = resolveClientId(headerClientId, body.clientId);
  const consent = readConsent(body.consent, { consentVersion });
  const note = readNote(body.note);
  const generatedAt = body.generatedAt === undefined || body.generatedAt === null
    ? null
    : canonicalIso(body.generatedAt);
  if (body.generatedAt !== undefined && body.generatedAt !== null && generatedAt === null) {
    throw fail('invalid_time', 'generatedAt 必须是合法 ISO 时间');
  }
  // 只加未来上界（设备时钟漂移 + 5 分钟容忍）；不加历史下界（旧测试夹具与设备时钟错误均依赖这一点）
  if (generatedAt !== null && Date.parse(generatedAt) > now() + 5 * 60 * 1000) {
    throw fail('invalid_time', 'generatedAt 不得晚于当前时间 5 分钟以上');
  }
  if (!isPlainObject(body.payload)) throw fail(kind === 'screening' ? 'invalid_assessment' : 'invalid_journey', 'payload 必须是对象');
  void maxNestedDepth;
  const emotion = kind === 'screening' ? readEmotionBlock(body.emotion ?? body.payload.emotion) : null;
  return { kind, clientId, consent, note, generatedAt, payload: body.payload, emotion };
}

/**
 * 构建报告（stored=false 时 reportId=null；report.id 与落库 id 一致）。
 * @param {{kind: string, payload: any, generatedAt: string, reportId: string|null, history?: any[], emotion?: {pre?: string, post?: string}|null}} input
 */
export function buildReport(input) {
  const { kind, payload, generatedAt, reportId, history = [], emotion = null, note = '' } = input;
  if (kind === 'screening') {
    const assessment = validateScreeningPayload({ ...payload, note });
    const emotionInput = emotion && (emotion.pre || emotion.post)
      ? { pre: emotion.pre ?? null, post: emotion.post ?? null }
      : null;
    const report = buildScreeningReport({
      assessment,
      clientRef: null,
      generatedAt,
      reportId,
      history,
      contentVersion,
      emotion: emotionInput
    });
    return { report, assessment, safetyReasons: report.safety.reasons, durationMs: assessment.durationMs, note: assessment.note };
  }
  const session = validateJourneyPayload(payload);
  session.note = note;
  const report = buildJourneyReport({
    session,
    generatedAt,
    reportId,
    history: [],
    contentVersion
  });
  return {
    report,
    assessment: null,
    safetyReasons: report.safety.reasons,
    durationMs: Number.isInteger(session.ink?.ms) ? session.ink.ms : null,
    note: sanitizeNote(session.note)
  };
}

/** 报告落库记录（不含原始 clientId，只含 32 hex client_hash） */
export function makeReportRecord({ report, kind, clientHash, consent, note, durationMs, createdAt }) {
  return {
    id: report.id,
    kind,
    clientHash,
    createdAt,
    generatedAt: report.generatedAt ?? null,
    report,
    consentStore: consent.store,
    consentResearch: consent.research,
    userNote: typeof note === 'string' ? note : '',
    durationMs: Number.isInteger(durationMs) ? durationMs : null,
    contentVersion,
    reportVersion: REPORT_VERSION,
    schemaVersion: REPORT_SCHEMA_VERSION
  };
}

/** 新报告 id（仅 stored=true 时使用；stored=false 用 null） */
export function newReportId() {
  return crypto.randomUUID();
}