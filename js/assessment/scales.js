// js/assessment/scales.js —— 量表计分、质量检查、安全标记（纯函数，前后端共用）
// 任何阈值/条目变化都必须同步 content/instruments.js 与 tests/unit/assessment-*.test.mjs。
import { PHQ9, GAD7, SLEEP_ITEM, ASSESSMENT } from '../../content/instruments.js';
import { SAFETY } from '../../content/safety.js';

export const ADVICE_RANK = { self: 0, watch: 1, consult: 2, urgent: 3 };
export const ADVICE_TIER = ['self', 'watch', 'consult', 'urgent'];

export class AssessmentError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'AssessmentError';
    this.code = code;
  }
}

const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

export function sanitizeNote(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, ASSESSMENT.maxNoteLength);
}

export function detectCrisisText(text) {
  if (typeof text !== 'string' || !text) return false;
  return SAFETY.crisisKeywords.some((word) => text.includes(word));
}

export function bandFor(total, bands) {
  for (const band of bands) {
    if (total >= band.min && total <= band.max) return band;
  }
  return total <= 0 ? bands[0] : bands[bands.length - 1];
}

export function scoreAnswers(answers, def) {
  if (!Array.isArray(answers) || answers.length !== def.items.length) {
    throw new AssessmentError('invalid_answers', `${def.name} 需要 ${def.items.length} 个回答`);
  }
  if (!answers.every((value) => isInt(value, 0, 3))) {
    throw new AssessmentError('invalid_answers', `${def.name} 的回答必须是 0–3 的整数`);
  }
  const items = def.items.map((prompt, index) => ({
    index,
    prompt,
    answer: answers[index],
    label: def.options[answers[index]].label
  }));
  const total = answers.reduce((sum, value) => sum + value, 0);
  const band = bandFor(total, def.bands);
  const safetyItem = def.safetyItemIndex >= 0 ? answers[def.safetyItemIndex] : 0;
  return {
    id: def.id,
    name: def.name,
    fullName: def.fullName,
    total,
    band: { id: band.id, label: band.label, min: band.min, max: band.max, advice: band.advice },
    safetyItem,
    items
  };
}

export function evaluateAssessment(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const phq9 = scoreAnswers(raw.phq9, PHQ9);
  const gad7 = scoreAnswers(raw.gad7, GAD7);

  if (!isInt(raw.sleep, 0, 3)) throw new AssessmentError('invalid_sleep', '睡眠影响必须是 0–3 的整数');
  const sleepOption = SLEEP_ITEM.options[raw.sleep];

  const durationMs = Number(raw.durationMs);
  if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > 2 * 60 * 60 * 1000) {
    throw new AssessmentError('invalid_duration', '作答时长不合法');
  }
  const startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : null;
  const finishedAt = typeof raw.finishedAt === 'string' ? raw.finishedAt : null;
  const note = sanitizeNote(raw.note);

  const flags = [];
  if (durationMs < ASSESSMENT.quality.minDurationMs) flags.push('too_fast');
  if (phq9.items.length >= ASSESSMENT.quality.straightLineMinItems && new Set(raw.phq9).size === 1 && raw.phq9[0] !== 0) flags.push('straight_line_phq9');
  if (gad7.items.length >= ASSESSMENT.quality.straightLineMinItems && new Set(raw.gad7).size === 1 && raw.gad7[0] !== 0) flags.push('straight_line_gad7');

  const reasons = [];
  if (phq9.safetyItem > 0) reasons.push('phq9_item9');
  if (detectCrisisText(note)) reasons.push('note_crisis');

  const adviceTier = ADVICE_TIER[Math.max(
    ADVICE_RANK[phq9.band.advice] ?? 0,
    ADVICE_RANK[gad7.band.advice] ?? 0
  )];

  return {
    phq9,
    gad7,
    sleep: { value: raw.sleep, label: sleepOption.label },
    startedAt,
    finishedAt,
    durationMs,
    note,
    quality: { flags, tooFast: flags.includes('too_fast') },
    safety: { flag: reasons.length > 0, reasons },
    adviceTier: reasons.length > 0 ? 'urgent' : adviceTier
  };
}

export function assessmentSummary(result) {
  return {
    phq9: result.phq9.total,
    gad7: result.gad7.total,
    sleep: result.sleep.value,
    adviceTier: result.adviceTier,
    safety: result.safety.flag
  };
}

export default evaluateAssessment;
