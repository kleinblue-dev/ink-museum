// 内容 + 资产 + 安全门禁（v2）。用法：node scripts/validate-content.mjs [--allow-missing-assets]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const allowMissing = process.argv.includes('--allow-missing-assets');
const errors = [];
const warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const chars = (s) => [...String(s ?? '')].length;
const importLocal = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

const REQUIRED_FILES = [
  'index.html', 'admin.html', 'js/main.js', 'css/base.css', 'css/admin.css', 'content/content.js', 'content/safety.js',
  'content/emotions.js', 'content/instruments.js', 'content/report.js', 'content/agent.js',
  'content/onboarding.js', 'content/audio.js', 'content/admin.js', 'data/masks.json',
  'js/assessment/emotion.js', 'js/assessment/scales.js', 'js/assessment/report.js',
  'js/agent/engine.js', 'js/agent-ui.js',
  'js/diag.js', 'js/confirm.js', 'js/data-export.js',
  'server/index.mjs', 'server/logger.mjs', 'scripts/lint-copy.mjs'
];

let CONTENT, SAFETY, EMOTIONS, MOOD_CHECK, PHQ9, GAD7, ASSESSMENT, AUDIO, ONBOARDING, REPORT;
try {
  ({ CONTENT } = await importLocal('content/content.js'));
  ({ SAFETY } = await importLocal('content/safety.js'));
  ({ EMOTIONS, MOOD_CHECK } = await importLocal('content/emotions.js'));
  ({ PHQ9, GAD7, ASSESSMENT } = await importLocal('content/instruments.js'));
  ({ AUDIO } = await importLocal('content/audio.js'));
  ({ ONBOARDING } = await importLocal('content/onboarding.js'));
  ({ REPORT } = await importLocal('content/report.js'));
} catch (e) {
  console.error('无法 import 内容模块：', e.message);
  process.exit(1);
}

const need = (obj, pathStr, test = (v) => v !== undefined && v !== null && v !== '') => {
  const parts = pathStr.split('.');
  let cur = obj;
  for (const p of parts) { if (cur == null || typeof cur !== 'object') { cur = undefined; break; } cur = cur[p]; }
  if (!test(cur)) err('缺少/非法字段 ' + pathStr);
  return cur;
};
const strMax = (v, n, label) => { if (typeof v !== 'string' || chars(v) > n) err(label + ' 应为 ≤' + n + ' 字，实际：' + JSON.stringify(v)); };

// ---------- 版本/基础 ----------
need(CONTENT, 'version');
if (!/^2\.\d+\.\d+$/.test(CONTENT.version || '')) err('content.version 必须是 2.x.y');
need(SAFETY, 'crisis.hotline');
if (SAFETY.crisis.hotline !== '12356') err('危机热线必须是 12356');
if (!Array.isArray(SAFETY.crisisKeywords) || SAFETY.crisisKeywords.length < 15) err('危机词表过短');
if (!Array.isArray(SAFETY.forbiddenClaims) || SAFETY.forbiddenClaims.length < 10) err('禁语表过短');
if (!SAFETY.resources || SAFETY.resources.length < 3) err('危机资源不足');

// ---------- 量表结构（原始条目纪律） ----------
if (PHQ9.items.length !== 9) err('PHQ-9 必须 9 题');
if (GAD7.items.length !== 7) err('GAD-7 必须 7 题');
if (PHQ9.safetyItemIndex !== 8) err('PHQ-9 第 9 题必须是安全题');
for (const scale of [PHQ9, GAD7]) {
  if (scale.bands[0].min !== 0) err(scale.name + ' 区间必须从 0 开始');
  if (scale.bands[scale.bands.length - 1].max !== scale.items.length * 3) err(scale.name + ' 区间上限错误');
  if (!scale.citation || !scale.license) err(scale.name + ' 缺少来源/许可');
}
if (!ASSESSMENT.disclaimer || !ASSESSMENT.sources || ASSESSMENT.sources.length < 2) err('ASSESSMENT 缺少免责/来源');
if (REPORT.disclaimer.indexOf('诊断') < 0) err('报告免责必须写明「不是诊断」');
if (REPORT.sources.boundary.indexOf('诊断') < 0) err('报告边界文案缺少诊断说明');
if (!SCREENING_UIHasDoctor()) err('筛查介绍必须写明「不是诊断」');
function SCREENING_UIHasDoctor() {
  try {
    const raw = fs.readFileSync(path.join(ROOT, 'content/report.js'), 'utf8');
    return raw.includes('不是诊断');
  } catch { return false; }
}

// ---------- 情绪/场景 ----------
if (!Array.isArray(EMOTIONS) || EMOTIONS.length !== 6) err('必须有 6 个情绪状态');
if (!MOOD_CHECK.valence || MOOD_CHECK.valence.options.length !== 3) err('心境题需要 3 个选项');
if (!MOOD_CHECK.sleep || MOOD_CHECK.sleep.options.length !== 3) err('睡眠题需要 3 个选项');
if (!Array.isArray(CONTENT.scenes) || CONTENT.scenes.length !== 6) err('必须有 6 个展厅');
const sceneIds = new Set();
const emotionSceneIds = new Set((EMOTIONS || []).map((e) => e.sceneId));
for (const [i, sc] of (CONTENT.scenes || []).entries()) {
  const at = 'scenes[' + i + ']';
  ['id', 'name', 'work.title', 'work.artist', 'work.dynasty', 'bg.wide', 'bg.tall', 'bg.thumb', 'bg.position'].forEach((k) => need(sc, k));
  if (sceneIds.has(sc.id)) err(at + '.id 重复: ' + sc.id);
  sceneIds.add(sc.id);
  strMax(sc.name, 4, at + '.name');
  if (!emotionSceneIds.has(sc.id)) warns.push('展厅 ' + sc.id + ' 没有被任何情绪状态使用');
  if (sc.opening.length > 2 || sc.closing.length > 2) err(at + ' opening/closing 超过 2 句');
  (sc.opening || []).concat(sc.closing || []).forEach((line) => { if (chars(line) > 18) err(at + ' 诗句过长：' + line); });
  if (!Array.isArray(sc.ink?.palette) || sc.ink.palette.length < 2) err(at + '.ink.palette 至少 2 色');
}
for (const emotion of EMOTIONS || []) {
  if (!sceneIds.has(emotion.sceneId)) err('情绪 ' + emotion.id + ' 指向不存在的展厅 ' + emotion.sceneId);
  if (!emotion.toneId || !emotion.summary) err('情绪 ' + emotion.id + ' 缺少 toneId/summary');
}
// v2.1：联系入口三个字段（反馈 URL 必填，邮箱/隐私页可空但格式要对）
const feedbackUrl = CONTENT.about && CONTENT.about.feedbackUrl;
if (typeof feedbackUrl !== 'string' || !/^https:\/\//.test(feedbackUrl)) err('about.feedbackUrl 必须是 https:// 开头的链接');
const contactEmail = (CONTENT.about && CONTENT.about.contactEmail) || '';
if (typeof contactEmail !== 'string' || (contactEmail.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))) err('about.contactEmail 必须是合法邮箱或空字符串');
const privacyPolicyUrl = (CONTENT.about && CONTENT.about.privacyPolicyUrl) || '';
if (typeof privacyPolicyUrl !== 'string' || (privacyPolicyUrl.length > 0 && !/^https:\/\//.test(privacyPolicyUrl))) err('about.privacyPolicyUrl 必须是 https:// 开头的链接或空字符串');
if (CONTENT.about && CONTENT.about.version !== 'v2.1.1') err('about.version 必须是 v2.1.1');
for (const key of ['cloudTitle', 'cloudCountsLine', 'confirmCloudTitle', 'confirmDelete', 'cloudDeleteFailed', 'diagCopy', 'exportLocal', 'exportRemote']) {
  need(CONTENT.settings, key);
}
if (!CONTENT.errors || !CONTENT.errors.rateLimited || !CONTENT.errors.server || !CONTENT.errors.network) err('errors 文案不完整');

if (!ONBOARDING.steps || ONBOARDING.steps.length !== 3) err('新手教程必须 3 步');
if (!AUDIO.tracks || AUDIO.tracks.length < 2) err('环境声至少 2 条');

// ---------- 文案纪律（基础项；详细扫描见 lint-copy） ----------
const forb = ['疗愈', '治愈', '疗效', '包治', '抑郁症', '焦虑症', '保证治好', '百分百', '准确率'];
const serialized = JSON.stringify(CONTENT) + JSON.stringify(EMOTIONS) + JSON.stringify(AUDIO);
for (const w of forb) if (serialized.includes(w)) err('文案出现违禁词「' + w + '」');
if (/MBTI/i.test(serialized)) err('不允许出现 MBTI');

// ---------- 资产 ----------
const assets = [];
for (const sc of CONTENT.scenes || []) for (const k of ['wide', 'tall', 'thumb']) assets.push(sc.bg[k]);
assets.push(CONTENT.entry?.bg?.wide, CONTENT.entry?.bg?.tall, 'assets/paper-tile.webp',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/og-image.webp');
for (const track of AUDIO.tracks || []) assets.push(track.src);
const BUDGET = {
  wide: 220 * 1024, tall: 180 * 1024, thumb: 60 * 1024, 'paper-tile': 40 * 1024,
  'icon-192': 120 * 1024, 'icon-512': 300 * 1024, og: 400 * 1024, audio: 1.7 * 1024 * 1024
};
const missing = [];
for (const p of assets.filter(Boolean)) {
  if (!exists(p)) { missing.push(p); continue; }
  const size = fs.statSync(path.join(ROOT, p)).size;
  let kind = null;
  if (/-wide\.webp$/.test(p)) kind = 'wide';
  else if (/-tall\.webp$/.test(p)) kind = 'tall';
  else if (/-thumb\.webp$/.test(p)) kind = 'thumb';
  else if (/paper-tile/.test(p)) kind = 'paper-tile';
  else if (/icon-192/.test(p)) kind = 'icon-192';
  else if (/icon-512/.test(p)) kind = 'icon-512';
  else if (/og-image/.test(p)) kind = 'og';
  else if (/\.m4a$/.test(p)) kind = 'audio';
  if (kind && size > BUDGET[kind]) err(p + ' 超预算：' + (size / 1024).toFixed(0) + 'KB > ' + (BUDGET[kind] / 1024).toFixed(0) + 'KB');
  if (/\.m4a$/.test(p) && size < 900 * 1024) err(p + ' 音频过小/损坏：' + (size / 1024).toFixed(1) + 'KB（应 ≈1MB）');
}
if (missing.length) {
  const msg = '资产缺失 ' + missing.length + ' 个：' + missing.join(', ');
  if (allowMissing) warn(msg + '（--allow-missing-assets 放行）'); else err(msg);
}
for (const f of REQUIRED_FILES) if (!exists(f)) err('缺文件：' + f);

// ---------- 输出 ----------
if (warns.length) { console.log('WARN'); warns.forEach((w) => console.log('  - ' + w)); }
if (errors.length) { console.log('ERROR'); errors.forEach((e) => console.log('  - ' + e)); process.exit(1); }
console.log('墨馆 v2 内容/资产门禁 PASS');
console.log('  version=' + CONTENT.version + ' scenes=' + CONTENT.scenes.map((s) => s.id).join('/') + ' emotions=' + EMOTIONS.map((e) => e.id).join('/'));
console.log('  资产 ' + assets.filter(Boolean).length + ' 个，量表 ' + (PHQ9.items.length + GAD7.items.length) + ' 题，危机热线 ' + SAFETY.crisis.hotline);
