// mood.js — v2 新增的「心境」一步：两行（心情 沉/平/明、昨夜睡得 浅/中/沉）→ classifyEmotion → 推荐墨境与色调。
// 文案全部来自 content/emotions.js；纯函数部分（无 DOM）有单测 tests/unit/web-v2-mood.test.mjs。
// 本模块只产出 mood 屏的正文（screen 外壳与下一步按钮由 journey.js 负责）。

import { MOOD_CHECK, EMOTIONS } from '../content/emotions.js';
import { classifyEmotion } from './assessment/emotion.js';
import { normalizeMoodLevel } from './state.js';
import { announce, button, el } from './ui.js';

export function moodRows() {
  return [
    { key: 'valence', question: MOOD_CHECK.valence.question, options: MOOD_CHECK.valence.options },
    { key: 'sleep', question: MOOD_CHECK.sleep.question, options: MOOD_CHECK.sleep.options }
  ];
}

export function moodOptionLabel(key, value) {
  const rows = moodRows();
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].key !== key) continue;
    const options = rows[i].options || [];
    for (let j = 0; j < options.length; j += 1) {
      if (options[j].value === value) return options[j].label || '';
    }
  }
  return '';
}

export function moodLevel(value) {
  return normalizeMoodLevel(value);
}

export function moodSelectionFrom(session) {
  return {
    valence: session ? normalizeMoodLevel(session.valence) : null,
    sleep: session ? normalizeMoodLevel(session.sleep) : null
  };
}

export function isMoodReady(session) {
  const selection = moodSelectionFrom(session);
  return selection.valence !== null && selection.sleep !== null;
}

// 缺值必须传 undefined（不是 null）：共享分类器把 null 当 0 处理，会误判成最沉一档。
function moodRawValue(value) {
  if (value === null || value === undefined || value === '') return undefined;
  return value;
}

// 把 session 的 pre 三滑杆 + mood 两行喂给共享分类器（确定性纯函数）。
export function classifySessionMood(session) {
  const s = session && typeof session === 'object' ? session : {};
  const pre = s.pre && typeof s.pre === 'object' ? s.pre : {};
  const selection = moodSelectionFrom(s);
  return classifyEmotion({
    tight: moodRawValue(pre.tight),
    tired: moodRawValue(pre.tired),
    scattered: moodRawValue(pre.scattered),
    valence: moodRawValue(selection.valence),
    sleep: moodRawValue(selection.sleep)
  });
}

// mood 结果写回 session：emotionPre（六状态 id）+ valence/sleep 已在 UI 层写。
export function applyMoodResult(session, emotion) {
  if (!session || !emotion || typeof emotion.id !== 'string') return session;
  session.emotionPre = emotion.id;
  return session;
}

export function emotionOfId(id) {
  if (typeof id !== 'string' || !id) return null;
  for (let i = 0; i < EMOTIONS.length; i += 1) {
    if (EMOTIONS[i].id === id) return EMOTIONS[i];
  }
  return null;
}

// 收卷前复算「此刻」情绪：post 三滑杆 + 来时的 valence/sleep（心情/睡眠只问一次）。
export function classifyPostMood(session) {
  const s = session && typeof session === 'object' ? session : {};
  const post = s.post && typeof s.post === 'object' ? s.post : {};
  const selection = moodSelectionFrom(s);
  return classifyEmotion({
    tight: moodRawValue(post.tight),
    tired: moodRawValue(post.tired),
    scattered: moodRawValue(post.scattered),
    valence: moodRawValue(selection.valence),
    sleep: moodRawValue(selection.sleep)
  });
}

export function moodToneId(emotionId) {
  const emotion = emotionOfId(emotionId);
  return emotion ? emotion.toneId : null;
}

export function moodSceneId(emotionId) {
  const emotion = emotionOfId(emotionId);
  return emotion ? emotion.sceneId : null;
}

// 「合此刻」小标 + 情绪名：文案由 content 字段拼成，不新增长句。
export function moodRecommendLabel(emotion) {
  if (!emotion || typeof emotion.name !== 'string') return MOOD_CHECK.recommended || '';
  return (MOOD_CHECK.recommended || '') + '「' + emotion.name + '」';
}

// mood 屏正文：两行选项 + 推荐结果。返回 { node, refresh, isComplete, getEmotion }。
export function createMoodBody(options) {
  const opts = options || {};
  const session = opts.session;
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : null;
  const rows = moodRows();
  const wrap = el('div', { class: 'mood-step' });
  const rowsBox = el('div', { class: 'mood-rows' });
  const choiceButtons = [];
  const reco = el('div', { class: 'mood-reco', hidden: true });
  let emotion = null;

  function recompute() {
    if (!isMoodReady(session)) {
      emotion = null;
      reco.hidden = true;
      return null;
    }
    emotion = classifySessionMood(session);
    applyMoodResult(session, emotion);
    reco.hidden = false;
    while (reco.firstChild) reco.removeChild(reco.firstChild);
    const meta = emotionOfId(emotion.id);
    reco.appendChild(el('span', { class: 'mood-reco-badge', text: MOOD_CHECK.recommended || '' }));
    reco.appendChild(el('span', { class: 'mood-reco-name', text: emotion.name || '' }));
    if (meta && meta.toneName) reco.appendChild(el('span', { class: 'mood-reco-tone', text: meta.toneName }));
    if (meta && meta.line) reco.appendChild(el('p', { class: 'mood-reco-line', text: meta.line }));
    announce(emotion.name || '');
    return emotion;
  }

  function syncPressed() {
    for (let i = 0; i < choiceButtons.length; i += 1) {
      const entry = choiceButtons[i];
      const current = normalizeMoodLevel(session[entry.key]);
      entry.btn.setAttribute('aria-pressed', current === entry.value ? 'true' : 'false');
    }
  }

  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    const rowNode = el('div', { class: 'mood-row' }, [
      el('p', { class: 'mood-row-label', text: row.question || '' })
    ]);
    const optionsBox = el('div', { class: 'mood-row-options', role: 'group', 'aria-label': row.question || '' });
    const options = row.options || [];
    for (let i = 0; i < options.length; i += 1) {
      const option = options[i];
      const choice = button(option.label || '', {
        class: 'mood-choice',
        pressed: normalizeMoodLevel(session[row.key]) === option.value,
        ariaLabel: (row.question || '') + ' ' + (option.label || '')
      });
      choice.dataset.moodKey = row.key;
      choice.dataset.moodValue = String(option.value);
      choice.addEventListener('click', () => {
        session[row.key] = option.value;
        syncPressed();
        recompute();
        if (onChange) onChange(emotion, session);
      });
      choiceButtons.push({ btn: choice, key: row.key, value: option.value });
      optionsBox.appendChild(choice);
    }
    rowNode.appendChild(optionsBox);
    rowsBox.appendChild(rowNode);
  }

  wrap.appendChild(rowsBox);
  wrap.appendChild(reco);
  recompute();
  syncPressed();

  return {
    node: wrap,
    refresh() {
      syncPressed();
      return recompute() || emotion;
    },
    isComplete() {
      return isMoodReady(session);
    },
    getEmotion() {
      return isMoodReady(session) ? emotion || recompute() : null;
    }
  };
}