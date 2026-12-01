// js/assessment/emotion.js —— 情绪分型（纯函数，前后端共用，有金标准测试）
// 输入：紧/累/乱 1–7、心情 1–3（沉/平/明）、昨夜睡眠 1–3（浅/中/沉）
// 输出：六个状态之一 + 各维分数 + 置信度；同分按 EMOTIONS 顺序定夺。
import { EMOTIONS, EMOTION_FALLBACK } from '../../content/emotions.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(Number(v)) ? Number(v) : lo));

function numOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeMoodInput(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    tight: clamp(numOr(r.tight, 4), 1, 7),
    tired: clamp(numOr(r.tired, 4), 1, 7),
    scattered: clamp(numOr(r.scattered, 4), 1, 7),
    valence: clamp(numOr(r.valence, 2), 1, 3),
    sleep: clamp(numOr(r.sleep, 2), 1, 3)
  };
}

export function emotionById(id) {
  return EMOTIONS.find((item) => item.id === id) || null;
}

export function emotionSceneId(id) {
  const emotion = emotionById(id);
  return emotion ? emotion.sceneId : null;
}

export function classifyEmotion(raw) {
  const input = normalizeMoodInput(raw);
  const t = (input.tight - 1) / 6;
  const f = (input.tired - 1) / 6;
  const s = (input.scattered - 1) / 6;
  const v = (input.valence - 1) / 2;
  const sl = (input.sleep - 1) / 2;

  const scores = {
    low: 0.50 * (1 - v) + 0.25 * f + 0.15 * (1 - sl) + 0.10 * s,
    tense: 0.50 * t + 0.20 * s + 0.20 * (1 - sl) + 0.10 * (1 - v),
    weary: 0.50 * f + 0.20 * (1 - v) + 0.20 * (1 - sl) + 0.10 * (1 - t),
    adrift: 0.55 * s + 0.20 * t + 0.15 * (1 - sl) + 0.10 * (1 - v),
    bright: 0.50 * v + 0.25 * (1 - f) + 0.15 * (1 - t) + 0.10 * sl,
    still: 0.30 * (1 - t) + 0.25 * (1 - f) + 0.25 * (1 - s) + 0.10 * v + 0.10 * sl
  };

  const order = EMOTIONS.map((item) => item.id);
  let bestId = order[0];
  let best = -Infinity;
  let second = -Infinity;
  for (const id of order) {
    const value = round4(scores[id]);
    if (value > best) {
      second = best;
      best = value;
      bestId = id;
    } else if (value > second) {
      second = value;
    }
  }
  const emotion = emotionById(bestId) || emotionById(EMOTION_FALLBACK) || EMOTIONS[0];
  return {
    id: emotion.id,
    name: emotion.name,
    label: emotion.label,
    sceneId: emotion.sceneId,
    toneId: emotion.toneId,
    confidence: round4(Math.max(0, best - second)),
    scores: roundScores(scores),
    input
  };
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function roundScores(scores) {
  const out = {};
  for (const key of Object.keys(scores)) out[key] = round4(scores[key]);
  return out;
}

export default classifyEmotion;
