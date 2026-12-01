// js/assessment/report.js —— 报告组装（确定性：同样的输入 + 同样的 generatedAt 得到同样的 JSON）
// 报告不经过大模型；所有结论来自量表分数与操作记录，避免编造与漂移。
import { REPORT } from '../../content/report.js';
import { ASSESSMENT } from '../../content/instruments.js';
import { SAFETY } from '../../content/safety.js';
import { EMOTIONS } from '../../content/emotions.js';
import { sanitizeNote, detectCrisisText } from './scales.js';

export const REPORT_SCHEMA_VERSION = '2.0.0';
export const REPORT_VERSION = '2.0.0';

function fill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (m, key) => (vars[key] == null ? m : String(vars[key])));
}

function emotionOf(id) {
  return EMOTIONS.find((item) => item.id === id) || null;
}

function minutesOf(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(1, Math.round(value / 60000));
}

function trendOf(history, generatedAt) {
  const rows = Array.isArray(history) ? history.filter((row) => row && Number.isFinite(row.phq9) && Number.isFinite(row.gad7)) : [];
  if (!rows.length) return { n: 0, line: REPORT.labels.firstTime, phq9Delta: null, gad7Delta: null, direction: null };
  const last = rows[0];
  const phq9Delta = last.phq9 == null ? null : last.phq9;
  const gad7Delta = last.gad7 == null ? null : last.gad7;
  return { n: rows.length, line: '', phq9Delta, gad7Delta, direction: null };
}

function trendLine(currentPhq, currentGad, history) {
  const rows = Array.isArray(history) ? history.filter((row) => row && Number.isFinite(row.phq9) && Number.isFinite(row.gad7)) : [];
  if (!rows.length) return REPORT.labels.firstTime;
  const last = rows[0];
  const d1 = currentPhq - last.phq9;
  const d2 = currentGad - last.gad7;
  const sign1 = d1 === 0 ? '持平' : d1 > 0 ? '高 ' + d1 + ' 分' : '低 ' + Math.abs(d1) + ' 分';
  return fill(REPORT.labels.trendLine, { n: rows.length, delta1: sign1, delta2: d2 === 0 ? '持平' : d2 > 0 ? '高 ' + d2 + ' 分' : '低 ' + Math.abs(d2) + ' 分' });
}

function qualityLines(flags) {
  const out = [];
  if (flags.includes('too_fast')) out.push(REPORT.labels.qualityFast);
  if (flags.includes('straight_line_phq9') || flags.includes('straight_line_gad7')) out.push(REPORT.labels.qualityFlat);
  if (!out.length) out.push(REPORT.labels.qualityOk);
  return out;
}

function adviceFor(tier, safetyFlag) {
  if (safetyFlag) return REPORT.crisisAdvice.concat(REPORT.advice.urgent);
  return REPORT.advice[tier] || REPORT.advice.self;
}

function sourcesBlock() {
  return [ASSESSMENT.sources[0], ASSESSMENT.sources[1], REPORT.sources.boundary];
}

function resourceList() {
  return SAFETY.resources.slice();
}

export function buildScreeningReport(input) {
  const {
    assessment,
    clientRef = null,
    generatedAt = null,
    reportId = null,
    history = [],
    contentVersion = null,
    emotion = null
  } = input || {};
  if (!assessment || !assessment.phq9 || !assessment.gad7) throw new Error('assessment 缺失');

  const phq = assessment.phq9;
  const gad = assessment.gad7;
  const tier = assessment.adviceTier;
  const safetyFlag = Boolean(assessment.safety && assessment.safety.flag);
  const note = sanitizeNote(assessment.note);

  const paragraphs = [
    fill(REPORT.phq[phq.band.id] || REPORT.phq.mild, { total: phq.total, band: phq.band.label }),
    fill(REPORT.gad[gad.band.id] || REPORT.gad.mild, { total: gad.total, band: gad.band.label }),
    REPORT.sleep[assessment.sleep.value],
    qualityLines(assessment.quality.flags)[0],
    trendLine(phq.total, gad.total, history)
  ];
  if (safetyFlag) paragraphs.push(REPORT.labels.safetyFlag);

  const advice = adviceFor(tier, safetyFlag);
  const emotionBlock = emotion && emotion.pre
    ? {
        pre: emotionOf(emotion.pre),
        post: emotionOf(emotion.post || emotion.pre),
        shifted: Boolean(emotion.post && emotion.pre && emotion.post !== emotion.pre)
      }
    : null;

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    reportVersion: REPORT_VERSION,
    contentVersion: contentVersion || '2.0.0',
    kind: 'screening',
    id: reportId,
    generatedAt,
    clientRef,
    title: REPORT.screeningTitle,
    subtitle: REPORT.subtitle,
    emotion: emotionBlock,
    scales: {
      phq9: {
        id: phq.id,
        name: phq.name,
        total: phq.total,
        band: phq.band,
        safetyItem: phq.safetyItem,
        items: phq.items
      },
      gad7: {
        id: gad.id,
        name: gad.name,
        total: gad.total,
        band: gad.band,
        items: gad.items
      },
      sleep: { value: assessment.sleep.value, label: assessment.sleep.label }
    },
    journey: null,
    trend: { n: history.length, line: trendLine(phq.total, gad.total, history) },
    safety: { flag: safetyFlag, reasons: assessment.safety.reasons || [], tier },
    quality: { flags: assessment.quality.flags, lines: qualityLines(assessment.quality.flags) },
    narrative: {
      summary: fill('PHQ-9 {p1} 分（{b1}），GAD-7 {p2} 分（{b2}）。', { p1: phq.total, b1: phq.band.label, p2: gad.total, b2: gad.band.label }),
      paragraphs,
      advice,
      doctor: { text: REPORT.doctor.text, items: REPORT.doctor.items }
    },
    note,
    resources: resourceList(),
    sources: sourcesBlock(),
    disclaimer: REPORT.disclaimer
  };
}

export function buildJourneyReport(input) {
  const {
    session,
    generatedAt = null,
    reportId = null,
    history = [],
    contentVersion = null
  } = input || {};
  const s = session && typeof session === 'object' ? session : {};
  const pre = emotionOf(s.emotionPre);
  const post = emotionOf(s.emotionPost) || pre;
  const scene = s.scene || null;
  const ink = s.ink || {};
  const strokes = Number.isFinite(ink.strokes) ? ink.strokes : 0;
  const stamps = Number.isFinite(ink.stamps) ? ink.stamps : 0;
  const minutes = minutesOf(ink.ms);

  const paragraphs = [];
  if (pre && post) {
    paragraphs.push(pre.id === post.id ? fill(REPORT.emotion.same, { name: pre.name }) : fill(REPORT.emotion.shifted, { pre: pre.name, post: post.name }));
  } else if (post) {
    paragraphs.push(fill(REPORT.emotion.postOnly, { name: post.name }));
  } else {
    paragraphs.push(REPORT.emotion.none);
  }
  paragraphs.push(REPORT.emotion.note);
  paragraphs.push(strokes > 0 ? fill(REPORT.journey.line, { strokes, stamps, minutes }) : REPORT.journey.noInk);
  paragraphs.push(REPORT.journey.exploratory);
  paragraphs.push(REPORT.labels.screeningHint);

  const note = sanitizeNote(s.note);
  const noteCrisis = detectCrisisText(note);
  const reasons = noteCrisis ? ['note_crisis'] : [];

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    reportVersion: REPORT_VERSION,
    contentVersion: contentVersion || '2.0.0',
    kind: 'journey',
    id: reportId,
    generatedAt,
    clientRef: null,
    title: REPORT.journeyTitle,
    subtitle: REPORT.subtitle,
    emotion: pre || post
      ? { pre: pre || null, post: post || null, shifted: Boolean(pre && post && pre.id !== post.id) }
      : null,
    scales: null,
    journey: {
      sceneId: s.sceneId || null,
      sceneName: scene && scene.name ? scene.name : null,
      work: scene && scene.work ? scene.work : null,
      ink: { strokes, stamps, ms: Number.isFinite(ink.ms) ? ink.ms : 0 },
      minutes,
      lineAnswer: s.lineAnswer || null,
      mood: s.mood || null,
      behaviorNote: REPORT.journey.exploratory
    },
    trend: { n: Array.isArray(history) ? history.length : 0, line: '' },
    safety: { flag: reasons.length > 0, reasons, tier: reasons.length ? 'urgent' : 'self' },
    quality: { flags: [], lines: [REPORT.labels.qualityOk] },
    narrative: {
      summary: pre || post ? fill('来时{pre}，此刻{post}。', { pre: pre ? '「' + pre.name + '」' : '未记录', post: post ? '「' + post.name + '」' : '未记录' }) : '这一程没有记录心境。',
      paragraphs,
      advice: REPORT.advice.self,
      doctor: { text: REPORT.doctor.text, items: REPORT.doctor.items }
    },
    note,
    resources: noteCrisis ? resourceList() : [],
    sources: sourcesBlock(),
    disclaimer: REPORT.disclaimer
  };
}

export function reportSummary(report) {
  if (!report) return null;
  return {
    id: report.id,
    kind: report.kind,
    generatedAt: report.generatedAt,
    title: report.title,
    phq9: report.scales ? report.scales.phq9.total : null,
    gad7: report.scales ? report.scales.gad7.total : null,
    band: report.scales ? report.scales.phq9.band.label : null,
    safety: Boolean(report.safety && report.safety.flag),
    adviceTier: report.safety ? report.safety.tier : null
  };
}

export function flattenReportForCsv(report) {
  const summary = reportSummary(report);
  const ink = report && report.journey ? report.journey.ink : null;
  return {
    report_id: summary && summary.id ? summary.id : '',
    kind: summary ? summary.kind : '',
    generated_at: summary ? summary.generatedAt : '',
    phq9_total: summary && summary.phq9 != null ? summary.phq9 : '',
    gad7_total: summary && summary.gad7 != null ? summary.gad7 : '',
    safety_flag: summary && summary.safety ? 1 : 0,
    advice_tier: summary && summary.adviceTier ? summary.adviceTier : '',
    emotion_pre: report && report.emotion && report.emotion.pre ? report.emotion.pre.id : '',
    emotion_post: report && report.emotion && report.emotion.post ? report.emotion.post.id : '',
    scene_id: report && report.journey ? (report.journey.sceneId || '') : '',
    ink_strokes: ink ? ink.strokes : '',
    ink_stamps: ink ? ink.stamps : '',
    ink_ms: ink ? ink.ms : ''
  };
}

export function reportToText(report) {
  if (!report) return '';
  const lines = [];
  lines.push(report.title + ' · ' + (report.generatedAt || ''));
  if (report.scales) {
    lines.push('PHQ-9 ' + report.scales.phq9.total + '（' + report.scales.phq9.band.label + '），GAD-7 ' + report.scales.gad7.total + '（' + report.scales.gad7.band.label + '）');
    lines.push('睡眠影响：' + report.scales.sleep.label);
  }
  if (report.narrative && Array.isArray(report.narrative.paragraphs)) lines.push(...report.narrative.paragraphs);
  if (report.narrative && Array.isArray(report.narrative.advice)) lines.push('接下来：' + report.narrative.advice.join(' '));
  lines.push(report.disclaimer);
  return lines.join('\n');
}

export default buildScreeningReport;
