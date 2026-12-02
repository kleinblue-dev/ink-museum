// scripts/lint-copy.mjs —— 文案门禁：AI 味 / 禁语 / 医疗承诺 / MBTI / emoji / 报告免责
// 用法：node scripts/lint-copy.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = [
  'content/content.js', 'content/emotions.js', 'content/instruments.js', 'content/report.js',
  'content/agent.js', 'content/onboarding.js', 'content/audio.js', 'content/safety.js', 'content/admin.js',
  'js/agent-ui.js',
  // js/agent/engine.js 是禁语/过滤实现本身，含词表；不按产品文案扫描
  'index.html'
];
function safeList(dir) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs).filter((name) => name.endsWith('.js')).map((name) => dir + '/' + name);
}

// AI 套话 / 机器人腔（出现在产品文案里即不合格）
const AI_SLOP = [
  '作为AI', '作为一个AI', '作为人工智能', '我理解你的感受', '希望对你有所帮助', '希望能帮到你',
  '我在这里陪伴你', '让我们一起', '总之，', '首先，', '其次，', '总而言之', '值得注意的是',
  '温暖你', '治愈你', '我会一直陪着你', '你的感受很重要'
];
// 医疗/效果承诺（绝对化）
const CLAIMS = [
  '保证治好', '包治', '百分百', '绝对能好', '一定能好', '疗效', '治愈率', '准确率',
  '药到病除', '一次就好', '永不复发', '根治'
];
const errors = [];
const warns = [];

function scan(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) { errors.push('缺失文案源：' + rel); return; }
  const name = path.basename(rel);
  const text = fs.readFileSync(abs, 'utf8');
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    const where = rel + ':' + (index + 1);
    const codeLine = !/^\s*\/\//.test(line);
    if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(line)) errors.push(where + ' 含 emoji');
    if (!codeLine) return;
    // content/safety.js 是禁语定义本身，豁免绝对化词扫描
    if (name !== 'safety.js') {
      for (const word of AI_SLOP) if (line.includes(word)) errors.push(where + ' AI 套话：' + word);
      for (const word of CLAIMS) if (line.includes(word)) errors.push(where + ' 效果承诺：' + word);
    }
    if (/MBTI/i.test(line)) errors.push(where + ' 不允许出现 MBTI');
  });
}

targets.forEach(scan);

// 结构性要求
const safety = fs.readFileSync(path.join(ROOT, 'content/safety.js'), 'utf8');
if (!safety.includes('12356')) errors.push('safety.js 缺少危机热线 12356');
const report = fs.readFileSync(path.join(ROOT, 'content/report.js'), 'utf8');
if (!report.includes('不是诊断')) errors.push('report.js 缺少「不是诊断」');
const instruments = fs.readFileSync(path.join(ROOT, 'content/instruments.js'), 'utf8');
if (!instruments.includes('PHQ-9') || !instruments.includes('GAD-7')) errors.push('instruments.js 缺少量表');
if (!instruments.includes('Kroenke') || !instruments.includes('Spitzer')) errors.push('instruments.js 缺少来源引用');

console.log('lint-copy：扫描 ' + targets.length + ' 个文案源');
if (warns.length) { console.log('WARN'); warns.forEach((w) => console.log('  - ' + w)); }
if (errors.length) { console.log('ERROR'); errors.forEach((e) => console.log('  - ' + e)); process.exit(1); }
console.log('PASS 文案门禁（无 AI 套话 / 无医疗承诺 / 无 MBTI / 无 emoji）');
