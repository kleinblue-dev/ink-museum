// tests/unit/assessment.test.mjs —— 量表计分 / 情绪分型 / 报告确定性 的金标准测试
// 任何条目、阈值、算法变更都必须让本文件失败，不允许改测试来迁就代码。
import test from 'node:test';
import assert from 'node:assert/strict';
import { PHQ9, GAD7, SLEEP_ITEM, ASSESSMENT } from '../../content/instruments.js';
import { EMOTIONS } from '../../content/emotions.js';
import { SAFETY } from '../../content/safety.js';
import {
  evaluateAssessment,
  scoreAnswers,
  bandFor,
  sanitizeNote,
  detectCrisisText,
  AssessmentError
} from '../../js/assessment/scales.js';
import { classifyEmotion, normalizeMoodInput } from '../../js/assessment/emotion.js';
import {
  buildScreeningReport,
  buildJourneyReport,
  reportSummary,
  flattenReportForCsv,
  reportToText,
  REPORT_SCHEMA_VERSION
} from '../../js/assessment/report.js';

const baseAnswers = { phq9: [0, 0, 0, 0, 0, 0, 0, 0, 0], gad7: [0, 0, 0, 0, 0, 0, 0] };
const fixedTime = '2026-12-01T12:00:00.000Z';

function assessment(overrides = {}) {
  return evaluateAssessment({
    ...baseAnswers,
    sleep: 0,
    durationMs: 120000,
    note: '',
    startedAt: fixedTime,
    finishedAt: fixedTime,
    ...overrides
  });
}

// ---------- 量表结构 ----------

test('PHQ-9 / GAD-7 条目数与选项符合原始量表', () => {
  assert.equal(PHQ9.items.length, 9);
  assert.equal(GAD7.items.length, 7);
  assert.equal(PHQ9.options.length, 4);
  assert.equal(GAD7.options.length, 4);
  assert.equal(PHQ9.safetyItemIndex, 8);
  assert.equal(SLEEP_ITEM.options.length, 4);
  for (const scale of [PHQ9, GAD7]) {
    assert.equal(scale.bands[0].min, 0);
    assert.equal(scale.bands[scale.bands.length - 1].max, scale.items.length * 3);
    for (let i = 1; i < scale.bands.length; i += 1) {
      assert.equal(scale.bands[i].min, scale.bands[i - 1].max + 1, scale.name + ' 区间必须连续');
    }
  }
});

test('安全资源包含 12356 / 120 / 110 与危机词表', () => {
  const values = SAFETY.resources.map((item) => item.value);
  assert.ok(values.includes('12356'));
  assert.ok(values.includes('120'));
  assert.ok(values.includes('110'));
  assert.ok(SAFETY.crisisKeywords.length >= 15);
  assert.ok(SAFETY.forbiddenClaims.some((line) => line.includes('诊断')));
});

// ---------- PHQ-9 金标准 ----------

test('PHQ-9 总分与区间（0/8/11/17/24）', () => {
  const cases = [
    { answers: [0, 0, 0, 0, 0, 0, 0, 0, 0], total: 0, band: 'minimal' },
    { answers: [1, 1, 1, 1, 1, 1, 1, 1, 0], total: 8, band: 'mild' },
    { answers: [2, 2, 2, 1, 1, 1, 1, 1, 0], total: 11, band: 'moderate' },
    { answers: [3, 3, 3, 2, 2, 2, 1, 1, 0], total: 17, band: 'moderately-severe' },
    { answers: [3, 3, 3, 3, 3, 3, 3, 3, 0], total: 24, band: 'severe' }
  ];
  for (const item of cases) {
    const scored = scoreAnswers(item.answers, PHQ9);
    assert.equal(scored.total, item.total);
    assert.equal(scored.band.id, item.band);
  }
});

test('PHQ-9 边界：4/5、9/10、14/15、19/20 均按原始阈值', () => {
  const at = (total) => {
    const answers = new Array(9).fill(0);
    let left = total;
    for (let i = 0; i < 9 && left > 0; i += 1) {
      const take = Math.min(3, left);
      answers[i] = take;
      left -= take;
    }
    return scoreAnswers(answers, PHQ9).band.id;
  };
  assert.equal(at(4), 'minimal');
  assert.equal(at(5), 'mild');
  assert.equal(at(9), 'mild');
  assert.equal(at(10), 'moderate');
  assert.equal(at(14), 'moderate');
  assert.equal(at(15), 'moderately-severe');
  assert.equal(at(19), 'moderately-severe');
  assert.equal(at(20), 'severe');
});

test('GAD-7 总分与区间（0/4/5/9/10/14/15/21）', () => {
  const bandOf = (answers) => scoreAnswers(answers, GAD7).band.id;
  assert.equal(bandOf([0, 0, 0, 0, 0, 0, 0]), 'minimal');
  assert.equal(bandOf([1, 1, 1, 1, 1, 0, 0]), 'mild');
  assert.equal(bandOf([2, 2, 2, 2, 1, 1, 0]), 'moderate');
  assert.equal(bandOf([3, 3, 3, 2, 2, 1, 1]), 'severe');
});

test('bandFor 覆盖端点', () => {
  assert.equal(bandFor(0, PHQ9.bands).id, 'minimal');
  assert.equal(bandFor(27, PHQ9.bands).id, 'severe');
  assert.equal(bandFor(21, GAD7.bands).id, 'severe');
});

// ---------- 输入校验 ----------

test('缺题/非整数/越界/时长为负 → AssessmentError', () => {
  const bad = [
    { ...baseAnswers, phq9: [0, 0, 0], sleep: 0, durationMs: 1000 },
    { ...baseAnswers, gad7: [0, 0, 0, 4, 0, 0, 0], sleep: 0, durationMs: 1000 },
    { ...baseAnswers, phq9: [0, 0, 0, 0, 0, 0, 0, 0, 1.5], sleep: 0, durationMs: 1000 },
    { ...baseAnswers, sleep: 4, durationMs: 1000 },
    { ...baseAnswers, sleep: 0, durationMs: -1 }
  ];
  for (const item of bad) {
    assert.throws(() => evaluateAssessment(item), (err) => err instanceof AssessmentError);
  }
});

test('备注清洗：去控制符、压缩空白、截断 80 字', () => {
  assert.equal(sanitizeNote('  a\u0000b  \n c '), 'a b c');
  const long = '字'.repeat(120);
  assert.equal(sanitizeNote(long).length, ASSESSMENT.maxNoteLength);
  assert.equal(sanitizeNote(123), '');
});

test('危机词检测中文短语', () => {
  assert.equal(detectCrisisText('我不想活了'), true);
  assert.equal(detectCrisisText('最近有点累'), false);
  assert.equal(detectCrisisText(''), false);
});

// ---------- 质量与安全 ----------

test('全 0 不算直线作答；非 0 全同才标记', () => {
  assert.deepEqual(assessment().quality.flags, []);
  const flat = assessment({ gad7: [1, 1, 1, 1, 1, 1, 1] });
  assert.ok(flat.quality.flags.includes('straight_line_gad7'));
  const flatPhq = assessment({ phq9: [2, 2, 2, 2, 2, 2, 2, 2, 2] });
  assert.ok(flatPhq.quality.flags.includes('straight_line_phq9'));
});

test('作答过快标记 too_fast', () => {
  const fast = assessment({ durationMs: 10000 });
  assert.deepEqual(fast.quality.flags, ['too_fast']);
});

test('PHQ-9 第 9 题 >0 → safety flag 且建议升级 urgent', () => {
  const result = assessment({ phq9: [1, 1, 1, 1, 1, 1, 1, 1, 1] });
  assert.equal(result.safety.flag, true);
  assert.deepEqual(result.safety.reasons, ['phq9_item9']);
  assert.equal(result.adviceTier, 'urgent');
});

test('备注含危机词 → safety flag', () => {
  const result = assessment({ note: '有想过自杀' });
  assert.equal(result.safety.flag, true);
  assert.ok(result.safety.reasons.includes('note_crisis'));
});

test('建议分级取两项量表中较高者', () => {
  const result = assessment({ phq9: [2, 2, 2, 1, 1, 1, 1, 1, 0], gad7: [0, 0, 0, 0, 0, 0, 0] });
  assert.equal(result.adviceTier, 'consult');
});

// ---------- 情绪分型 ----------

test('情绪分型金标准六例', () => {
  const cases = [
    { input: { tight: 7, tired: 3, scattered: 3, valence: 1, sleep: 1 }, id: 'tense' },
    { input: { tight: 2, tired: 7, scattered: 2, valence: 2, sleep: 1 }, id: 'weary' },
    { input: { tight: 2, tired: 2, scattered: 2, valence: 3, sleep: 3 }, id: 'bright' },
    { input: { tight: 1, tired: 1, scattered: 1, valence: 2, sleep: 2 }, id: 'still' },
    { input: { tight: 3, tired: 3, scattered: 7, valence: 2, sleep: 2 }, id: 'adrift' },
    { input: { tight: 3, tired: 6, scattered: 4, valence: 1, sleep: 1 }, id: 'low' }
  ];
  for (const item of cases) {
    const result = classifyEmotion(item.input);
    assert.equal(result.id, item.id, JSON.stringify(item.input) + ' → ' + result.id);
    assert.ok(result.confidence >= 0);
    const def = EMOTIONS.find((emotion) => emotion.id === result.id);
    assert.equal(result.sceneId, def.sceneId);
  }
});

test('情绪输入越界被夹到 1–7 / 1–3', () => {
  const input = normalizeMoodInput({ tight: 99, tired: -3, scattered: 'x', valence: 0, sleep: 9 });
  assert.equal(input.tight, 7);
  assert.equal(input.tired, 1);
  assert.equal(input.scattered, 4);
  assert.equal(input.valence, 1);
  assert.equal(input.sleep, 3);
});

test('六个情绪都有场景与色调', () => {
  for (const emotion of EMOTIONS) {
    assert.ok(emotion.sceneId);
    assert.ok(emotion.toneId);
    assert.ok(emotion.summary.length > 0);
  }
});

// ---------- 报告 ----------

test('筛查报告结构完整且确定性（同输入逐字节相同）', () => {
  const a = assessment({ phq9: [2, 2, 2, 1, 1, 1, 1, 1, 0], gad7: [1, 1, 2, 1, 1, 0, 1], sleep: 2, note: '最近累' });
  const reportA = buildScreeningReport({ assessment: a, generatedAt: fixedTime, reportId: 'r-1', history: [] });
  const reportB = buildScreeningReport({ assessment: a, generatedAt: fixedTime, reportId: 'r-1', history: [] });
  assert.equal(JSON.stringify(reportA), JSON.stringify(reportB));
  assert.equal(reportA.schemaVersion, REPORT_SCHEMA_VERSION);
  assert.equal(reportA.kind, 'screening');
  assert.equal(reportA.scales.phq9.total, 11);
  assert.equal(reportA.scales.phq9.band.label, '中度');
  assert.equal(reportA.scales.gad7.total, 7);
  assert.equal(reportA.scales.sleep.value, 2);
  assert.equal(reportA.safety.flag, false);
  assert.ok(reportA.narrative.advice.length >= 2);
  assert.ok(reportA.disclaimer.includes('不是诊断') || reportA.disclaimer.includes('诊断'));
  assert.ok(reportA.sources.some((line) => line.includes('PHQ-9')));
});

test('危机报告带资源且建议含 12356', () => {
  const a = assessment({ phq9: [1, 1, 1, 1, 1, 1, 1, 1, 1] });
  const report = buildScreeningReport({ assessment: a, generatedAt: fixedTime });
  assert.equal(report.safety.flag, true);
  assert.equal(report.safety.tier, 'urgent');
  assert.ok(report.resources.some((item) => item.value === '12356'));
  assert.ok(report.narrative.advice.join('').includes('12356'));
});

test('趋势：有历史时给出与上次比较', () => {
  const a = assessment();
  const report = buildScreeningReport({
    assessment: a,
    generatedAt: fixedTime,
    history: [{ phq9: 12, gad7: 9, generatedAt: '2026-11-01T00:00:00.000Z' }]
  });
  assert.ok(report.trend.line.includes('低'));
});

test('journey 报告：情绪迁移与落墨统计', () => {
  const report = buildJourneyReport({
    session: {
      emotionPre: 'tense',
      emotionPost: 'still',
      sceneId: 'water',
      scene: { name: '静水', work: { title: '水图', artist: '马远', dynasty: '南宋' } },
      ink: { strokes: 7, stamps: 2, ms: 312000 },
      note: '',
      mood: 'quiet'
    },
    generatedAt: fixedTime
  });
  assert.equal(report.kind, 'journey');
  assert.equal(report.emotion.pre.id, 'tense');
  assert.equal(report.emotion.post.id, 'still');
  assert.equal(report.journey.ink.strokes, 7);
  assert.equal(report.journey.minutes, 5);
  assert.ok(report.narrative.paragraphs.some((line) => line.includes('紧绷')));
});

test('journey 备注危机词 → safety', () => {
  const report = buildJourneyReport({
    session: { emotionPre: 'still', emotionPost: 'still', ink: { strokes: 0, stamps: 0, ms: 0 }, note: '想过自残' },
    generatedAt: fixedTime
  });
  assert.equal(report.safety.flag, true);
});

test('summary / CSV / text 导出字段稳定', () => {
  const a = assessment();
  const report = buildScreeningReport({ assessment: a, generatedAt: fixedTime, reportId: 'r-2' });
  const summary = reportSummary(report);
  assert.equal(summary.kind, 'screening');
  assert.equal(summary.phq9, 0);
  const csv = flattenReportForCsv(report);
  assert.equal(csv.report_id, 'r-2');
  assert.equal(csv.phq9_total, 0);
  assert.equal(csv.safety_flag, 0);
  const text = reportToText(report);
  assert.ok(text.includes('PHQ-9'));
  assert.ok(text.includes('不是诊断') || text.includes('诊断'));
});
