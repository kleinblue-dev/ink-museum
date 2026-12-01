// web-v2-mood.test.mjs — mood 步纯逻辑：两行选择 → classifyEmotion → 六状态 / 色调 / 推荐墨境。

import test from 'node:test';
import assert from 'node:assert/strict';

import { EMOTIONS, MOOD_CHECK } from '../../content/emotions.js';
import {
  applyMoodResult,
  classifyPostMood,
  classifySessionMood,
  emotionOfId,
  isMoodReady,
  moodLevel,
  moodOptionLabel,
  moodRecommendLabel,
  moodRows,
  moodSceneId,
  moodSelectionFrom,
  moodToneId
} from '../../js/mood.js';
import { createSession, normalizeMoodLevel } from '../../js/state.js';

function sessionWith(pre, valence, sleep) {
  const session = createSession('2026-01-01T00:00:00.000Z');
  session.pre = Object.assign({ tight: 4, tired: 4, scattered: 4 }, pre || {});
  session.valence = valence;
  session.sleep = sleep;
  return session;
}

test('mood 两行来自 content/emotions.js（心情 沉/平/明、睡眠 浅/中/沉）', () => {
  const rows = moodRows();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].key, 'valence');
  assert.equal(rows[1].key, 'sleep');
  assert.deepEqual(rows[0].options.map((item) => item.label), ['沉', '平', '明']);
  assert.deepEqual(rows[1].options.map((item) => item.label), ['浅', '中', '沉']);
  assert.deepEqual(rows[0].options.map((item) => item.value), [1, 2, 3]);
  assert.equal(rows[0].question, MOOD_CHECK.valence.question);
});

test('moodLevel / moodSelectionFrom / isMoodReady 只认 1..3 整数', () => {
  assert.equal(moodLevel(1), 1);
  assert.equal(moodLevel(3), 3);
  assert.equal(moodLevel(0), null);
  assert.equal(moodLevel(2.6), 3);
  assert.equal(moodLevel('2'), 2);
  assert.equal(normalizeMoodLevel(2), 2);

  const session = sessionWith({}, null, 2);
  assert.deepEqual(moodSelectionFrom(session), { valence: null, sleep: 2 });
  assert.equal(isMoodReady(session), false);
  session.valence = 1;
  assert.equal(isMoodReady(session), true);
});

test('classifySessionMood：六种状态各有确定的输入组合', () => {
  const cases = [
    { name: 'low（沉郁）', pre: { tight: 5, tired: 4, scattered: 3 }, valence: 1, sleep: 1, expect: 'low' },
    { name: 'tense（紧绷）', pre: { tight: 7, tired: 3, scattered: 4 }, valence: 2, sleep: 2, expect: 'tense' },
    { name: 'weary（疲惫）', pre: { tight: 3, tired: 7, scattered: 3 }, valence: 1, sleep: 2, expect: 'weary' },
    { name: 'adrift（纷乱）', pre: { tight: 5, tired: 3, scattered: 7 }, valence: 2, sleep: 2, expect: 'adrift' },
    { name: 'bright（明快）', pre: { tight: 1, tired: 1, scattered: 1 }, valence: 3, sleep: 3, expect: 'bright' },
    { name: 'still（静水）', pre: { tight: 1, tired: 1, scattered: 1 }, valence: 2, sleep: 3, expect: 'still' }
  ];
  for (const item of cases) {
    const result = classifySessionMood(sessionWith(item.pre, item.valence, item.sleep));
    assert.equal(result.id, item.expect, item.name);
    assert.equal(result.sceneId, emotionOfId(item.expect).sceneId, item.name);
    assert.equal(result.toneId, emotionOfId(item.expect).toneId, item.name);
    assert.equal(typeof result.confidence, 'number');
  }
});

test('classifySessionMood：输入缺失也不抛，回落到合法六状态', () => {
  const bare = createSession('2026-01-01T00:00:00.000Z');
  const result = classifySessionMood(bare);
  assert.ok(EMOTIONS.some((emotion) => emotion.id === result.id));
  assert.equal(result.input.tight, 4);
  assert.equal(result.input.valence, 2);
});

test('applyMoodResult：把情绪 id 写回 session.emotionPre', () => {
  const session = sessionWith({}, 1, 1);
  const emotion = classifySessionMood(session);
  applyMoodResult(session, emotion);
  assert.equal(session.emotionPre, 'low');
  applyMoodResult(session, null);
  assert.equal(session.emotionPre, 'low');
  applyMoodResult(session, { id: 5 });
  assert.equal(session.emotionPre, 'low');
});

test('classifyPostMood：收卷时用 post 三滑杆复算，心情/睡眠沿用 mood 步', () => {
  const session = sessionWith({ tight: 6, tired: 2, scattered: 2 }, 3, 3);
  session.post = { tight: 1, tired: 1, scattered: 1, mood: 'quiet' };
  const result = classifyPostMood(session);
  assert.ok(EMOTIONS.some((emotion) => emotion.id === result.id));
  assert.equal(result.input.valence, 3);
  assert.equal(result.input.sleep, 3);
  assert.equal(result.input.tight, 1);
});

test('tone / scene 映射与 content/emotions.js 一致；推荐标含情绪名', () => {
  for (const emotion of EMOTIONS) {
    assert.equal(moodToneId(emotion.id), emotion.toneId);
    assert.equal(moodSceneId(emotion.id), emotion.sceneId);
    const label = moodRecommendLabel({ name: emotion.name });
    assert.ok(label.indexOf(emotion.name) >= 0);
    assert.ok(label.indexOf(MOOD_CHECK.recommended) >= 0);
  }
  assert.equal(moodToneId('nope'), null);
  assert.equal(moodSceneId('nope'), null);
  assert.equal(emotionOfId('still').name, '静水');
  assert.equal(emotionOfId(null), null);
  assert.equal(moodOptionLabel('valence', 1), '沉');
  assert.equal(moodOptionLabel('sleep', 3), '沉');
  assert.equal(moodOptionLabel('valence', 9), '');
});