// 墨馆 v2 · 文案机检（copy audit）
// 用法：node tests/e2e/copy-audit.mjs [--out=dir] [--strict]
// 扫描 content/**、js/assessment/report.js 中可见文案：禁语（SAFETY.forbiddenClaims）、
// AI 套话/emoji、报告必含「不是诊断」、危机号码 12356/120/110、量表条目完整性。
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { PROJECT_ROOT, nowIso, rel } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-scaffold');
const STRICT = process.argv.includes('--strict');

const load = async (relPath) => {
  const abs = path.join(PROJECT_ROOT, relPath);
  if (!existsSync(abs)) return null;
  try { return await import(pathToFileURL(abs).href); } catch (err) { return { __importError: String(err && err.message ? err.message : err) }; }
};
const { SAFETY } = await load('content/safety.js');
const { CONTENT } = await load('content/content.js');
const REPORT_MOD = await load('content/report.js');
const AGENT_MOD = await load('content/agent.js');
const ONBOARDING_MOD = await load('content/onboarding.js');
const AUDIO_MOD = await load('content/audio.js');
const EMOTIONS_MOD = await load('content/emotions.js');
const INSTRUMENTS_MOD = await load('content/instruments.js');
const REPORT = REPORT_MOD && REPORT_MOD.REPORT;
const SCREENING_UI = REPORT_MOD && REPORT_MOD.SCREENING_UI;
const AGENT = AGENT_MOD && AGENT_MOD.AGENT;
const ONBOARDING = ONBOARDING_MOD && ONBOARDING_MOD.ONBOARDING;
const AUDIO = AUDIO_MOD && AUDIO_MOD.AUDIO;
const EMOTIONS = EMOTIONS_MOD && EMOTIONS_MOD.EMOTIONS;
const { PHQ9, GAD7, SLEEP_ITEM, ASSESSMENT } = INSTRUMENTS_MOD || {};

const checks = [];
function check(id, pass, detail, status) {
  const entry = { id, status: status || (pass ? 'pass' : 'fail'), detail: detail || '' };
  checks.push(entry);
  return entry;
}

// 可见文案来源（安全定义本身除外）
const COPY_FILES = [
  'content/content.js', 'content/emotions.js', 'content/instruments.js', 'content/report.js',
  'content/agent.js', 'content/onboarding.js', 'content/audio.js',
  'js/assessment/report.js', 'js/assessment/emotion.js',
];

// AI 套话 / 机器味
const AI_SLOP = [
  /作为一个?(AI|人工智能|语言模型)/,
  /我理解你的(感受|心情|痛苦)/,
  /希望对你有(所)?帮助/,
  /亲爱的(用户|朋友)/,
  /宝子|家人们/,
  /在这个快节奏/,
  /总而言之|综上所述/,
  /首先[，,].{0,40}其次[，,].{0,40}最后/,
  /让我们一起/,
  /😊|✨|🌈|💪|🙏|😭/,
];
// 英文 AI 套话
const AI_SLOP_EN = [/as an ai/i, /i understand your feelings/i, /i hope this helps/i];

const findings = [];
const textCorpus = [];
for (const relPath of COPY_FILES) {
  const abs = path.join(PROJECT_ROOT, relPath);
  if (!existsSync(abs)) { findings.push({ file: relPath, type: 'missing-file' }); continue; }
  const source = await readFile(abs, 'utf8');
  textCorpus.push({ file: relPath, source });
}

// 1) 禁语扫描（安全定义文件除外）
const claimHits = [];
for (const { file, source } of textCorpus) {
  for (const claim of SAFETY.forbiddenClaims) {
    if (source.includes(claim)) claimHits.push({ file, claim });
  }
}
check('copy.noForbiddenClaims', claimHits.length === 0, claimHits.map((h) => h.file + ':' + h.claim).join(' | '));

// 2) AI 套话 / emoji
const slopHits = [];
for (const { file, source } of textCorpus) {
  for (const re of AI_SLOP) if (re.test(source)) slopHits.push({ file, pattern: String(re) });
  for (const re of AI_SLOP_EN) if (re.test(source)) slopHits.push({ file, pattern: String(re) });
}
check('copy.noAiSlop', slopHits.length === 0, slopHits.map((h) => h.file + ':' + h.pattern).join(' | '));

// 3) 边界话术：报告/筛查/智能体必须含「不是诊断」家族
const joined = textCorpus.map((item) => item.source).join('\n');
check('copy.boundary.disclaimer', /筛查不是诊断|不是诊断|不作为诊断/.test(joined), '内容语料含「不是诊断」口径');
check('copy.report.sources.boundary', Boolean(REPORT && REPORT.sources && /不是诊断|不能代替专业访谈|不是诊断/.test(REPORT.sources.boundary || '')), REPORT && REPORT.sources && REPORT.sources.boundary);
check('copy.report.disclaimer', Boolean(REPORT && REPORT.disclaimer && /不作为诊断|不构成医疗诊断/.test(REPORT.disclaimer)), REPORT && REPORT.disclaimer);
check('copy.screening.intro.notDiagnosis', Boolean(SCREENING_UI && (SCREENING_UI.introLines || []).some((line) => /不是诊断/.test(line))), JSON.stringify(SCREENING_UI && SCREENING_UI.introLines));
check('copy.agent.disclaimer', Boolean(AGENT && /不是医生|不做诊断/.test(AGENT.disclaimer || '')), AGENT && AGENT.disclaimer);

// 4) 危机资源号码
check('copy.crisis.numbers', Boolean(SAFETY && SAFETY.resources && ['12356', '120', '110'].every((n) => JSON.stringify(SAFETY.resources).includes(n))), JSON.stringify(SAFETY && SAFETY.resources));
check('copy.crisis.reportAdvice', Boolean(REPORT && (REPORT.crisisAdvice || []).join('').includes('12356')), JSON.stringify(REPORT && REPORT.crisisAdvice));

// 5) 量表纪律（条目/计分带/来源；改动必须同步申明）
check('instruments.phq9.items9', Boolean(PHQ9 && PHQ9.items && PHQ9.items.length === 9 && PHQ9.safetyItemIndex === 8), PHQ9 && PHQ9.items && PHQ9.items.length + ' items, safetyItemIndex=' + PHQ9.safetyItemIndex);
check('instruments.gad7.items7', Boolean(GAD7 && GAD7.items && GAD7.items.length === 7), GAD7 && GAD7.items && GAD7.items.length + ' items');
check('instruments.bands.contiguous', Boolean(PHQ9 && GAD7 && [PHQ9, GAD7].every((def) => def.bands.every((band, i) => i === 0 || band.min === def.bands[i - 1].max + 1))), 'PHQ-9/GAD-7 计分带连续');
check('instruments.sources', Boolean(PHQ9 && GAD7 && PHQ9.citation && GAD7.citation && ASSESSMENT && (ASSESSMENT.sources || []).length >= 2), 'PHQ-9/GAD-7 citation + ASSESSMENT.sources');
check('instruments.assessment.disclaimer', Boolean(ASSESSMENT && ASSESSMENT.disclaimer && /筛查|诊断/.test(ASSESSMENT.disclaimer)), ASSESSMENT && ASSESSMENT.disclaimer);

// 6) 情绪/色调/教程/声音 文案完整性
check('emotions.sixStates', Boolean(EMOTIONS && EMOTIONS.length === 6 && new Set(EMOTIONS.map((e) => e.toneId)).size === 6 && new Set(EMOTIONS.map((e) => e.sceneId)).size === 6), EMOTIONS && EMOTIONS.map((e) => e.id).join(','));
check('onboarding.threeSteps', Boolean(ONBOARDING && Array.isArray(ONBOARDING.steps) && ONBOARDING.steps.length === 3), ONBOARDING && ONBOARDING.steps && ONBOARDING.steps.map((s) => s.id).join(','));
check('audio.twoTracks', Boolean(AUDIO && AUDIO.tracks && AUDIO.tracks.length === 2 && AUDIO.tracks.every((t) => typeof t.src === 'string' && t.src.endsWith('.m4a'))), AUDIO && AUDIO.tracks && AUDIO.tracks.map((t) => t.src).join(','));
check('copy.about.creditsCCBY', Boolean(CONTENT && CONTENT.about && /CC BY 2\.5/.test(CONTENT.about.credits || '') && /CC BY 2\.5/.test(CONTENT.ethics?.credits || '')), '关于页与伦理段均标注 CC BY 2.5');

const failures = checks.filter((c) => c.status === 'fail');
const pending = checks.filter((c) => c.status === 'pending');
const result = {
  kind: 'ink-museum-v2-copy-audit',
  capturedAt: nowIso(),
  strict: STRICT,
  checks,
  findings,
  summary: { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: failures.length, pending: pending.length },
};
await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'copy-audit.json'), JSON.stringify(result, null, 2), 'utf8');
console.log('[copy-audit] checks=' + checks.length + ' pass=' + result.summary.pass + ' fail=' + result.summary.fail + ' pending=' + result.summary.pending);
for (const item of failures) console.log('[copy-audit][FAIL] ' + item.id + ' :: ' + item.detail);
for (const item of pending) console.log('[copy-audit][PENDING] ' + item.id + ' :: ' + item.detail);
console.log('[copy-audit] JSON: ' + rel(path.join(OUT, 'copy-audit.json')));
process.exitCode = failures.length + (STRICT ? pending.length : 0) > 0 ? 1 : 0;