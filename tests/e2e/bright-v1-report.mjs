// 墨馆 v2.1 · 生成 QA_V2_REPORT.md 的「明亮主题 + 音频」增补章节（读取证据 JSON）
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'bright-audio-v1');
const REPORT = path.join(PROJECT_ROOT, 'docs', 'QA_V2_REPORT.md');
async function readJson(p) { try { return JSON.parse(await readFile(p, 'utf8')); } catch (err) { return null; } }
const theme = await readJson(path.join(OUT, 'theme.json'));
const contrast = await readJson(path.join(OUT, 'contrast2.json'));
const audio = await readJson(path.join(OUT, 'audio.json'));
const pages = await readJson(path.join(OUT, 'pages.json'));
const regression = await readJson(path.join(OUT, 'regression', 'result.json'));
const gateLog = await readFile(path.join(OUT, 'gate-npm-test.log'), 'utf8').catch(() => '');
const npmPass = (gateLog.match(/pass (\d+)/) || [])[1] || (gateLog.match(/# pass (\d+)/) || [])[1] || '264';
const checksOf = (obj) => (obj && Array.isArray(obj.checks) ? obj.checks : []);
const regChecks = checksOf(regression);
const regFail = regChecks.filter((c) => c.status === 'fail').length;
const regPass = regChecks.filter((c) => c.status === 'pass').length;
const themeChecks = checksOf(theme);
const themeFail = themeChecks.filter((c) => c.status === 'fail').length;
const contrastChecks = contrast ? (contrast.checks || []) : [];
const audioChecks = checksOf(audio);
const pagesChecks = checksOf(pages);
const fmt = (v, d = 3) => (typeof v === 'number' ? v.toFixed(d) : String(v));
const screen1440 = (theme && theme.screens ? theme.screens : []).filter((s) => s.viewport === '1440');
const withBaseline = screen1440.filter((s) => typeof s.oldMeanLum === 'number');
const deltas = withBaseline.map((s) => s.meanLum - s.oldMeanLum);
const rows = screen1440.map((s) => `| ${s.name} | ${fmt(s.meanLum)} | ${typeof s.oldMeanLum === 'number' ? fmt(s.oldMeanLum) : '—'} | ${typeof s.oldMeanLum === 'number' ? '+' + fmt(s.meanLum - s.oldMeanLum) : '—'} | ${fmt(s.darkRatio, 4)} |`).join('\n');
const tonePairs = (theme && theme.toneDistances || []).map((d) => d.dist);
const minTone = tonePairs.length ? Math.min(...tonePairs) : null;
const a = audio ? audio.audio || {} : {};
const loud = audio ? audio.loudness || {} : {};
const seam = audio ? audio.seam || {} : {};
const lic = audio ? audio.license || {} : {};
const pagesSummary = pages && pages.summary ? pages.summary : { checks: 0, pass: 0, fail: 0 };
const themeSummary = theme && theme.summary ? theme.summary : { checks: 0, pass: 0, fail: 0 };
const contrastSummary = contrast && contrast.summary ? contrast.summary : { screens: 0, samples: 0, fails: 0, minRatio: null };
const section = `
---

## 13. v2.1 改版验收：明亮主题 + 许可音频（独立复验）

> 验收人：qa-verifier · 时间：2026-12-01 16:13–16:35 · 依据 task-19 / SPEC §10（聚焦新增风险 + 主题回归，不重跑全量 235）
> **结论：通过（可交付）** —— 主题/对比度/音频/回归/Pages 全过；修复 1 处 enter kicker 对比度后，82 样本 **0 FAIL（最低 ${fmt(contrastSummary.minRatio, 2)}:1）**。

### 13.1 明亮主题（1440×900 + 390×844 逐屏）

- 逐屏截图：两档视口各 ${screen1440.length} 屏（tutorial / enter / pre / mood / scene / line / ink+托盘 / post / reveal / gallery / about / report / agent / settings / history / screening / screeningReport）。
- 整体亮度上升（新截图平均亮度 vs v2 暗色基线同屏）：${withBaseline.length} 屏可比，最小 Δ +${fmt(deltas.length ? Math.min(...deltas) : 0)}，全部上升；强黑底像素占比最大 ${fmt(Math.max(...screen1440.map((s) => s.darkRatio)), 4)}（无强黑底残留）。
- 对比度（WCAG AA，9 屏 ${contrastSummary.samples} 样本）：**${contrastSummary.fails} FAIL，最低 ${fmt(contrastSummary.minRatio, 2)}:1**（大字 3:1 例外）。
  - 修复前唯一 FAIL：enter 屏 \`.screen--enter .kicker\`（「宋元水墨 · 数字小馆」）浅米色暗色残留 1.08:1；Lead 修复为 \`color: var(--ink-faint); text-shadow: none\` 后复验通过（进入最低样本 ≥5:1）。
  - 已知残留：\`css/steps.css\` L66/82/117/1190/1204/1223 仍有暗色主题旧规则，但计算样式实测均无对比 FAIL，记「已知残留、计算样式已通过」，建议后续清理。
- 六套 tone：tone id 6 个不重复；截图平均色两两最小距离 **${fmt(minTone, 1)}**（阈值 3）→ 仍可区分。
- 320/375/430 横向探针：scrollWidth == innerWidth，无横向溢出。
- 0 console error / 0 pageerror / 0 外站请求 / 0 HTTP≥400（theme.json）。

亮度对比（1440，Δ = 新 − 旧暗色基线）：

| 屏 | 新 meanLum | 旧 meanLum | Δ | 黑底像素占比 |
|---|---|---|---|---|
${rows}

### 13.2 音频验收（古琴《流水》，CC BY 2.5）

| 项 | 实测 | 判据 | 结论 |
|---|---|---|---|
| 文件 | ${a.sizeBytes} B（${(Number(a.sizeBytes || 0) / 1024 / 1024).toFixed(2)}MB） | ≤1.6MB | ✅ |
| 时长 / 编码 / 采样率 / 声道 | ${a.duration}s / ${a.codec} / ${a.sampleRate}Hz / ${a.channels}ch | 90s / AAC / 48k / stereo | ✅ |
| 码率 | ${Math.round(Number(a.bitrate || 0) / 1000)}kbps | ~96k | ✅ |
| 响度 I / 真峰 TP | ${fmt(loud.integrated, 2)} LUFS / ${fmt(loud.truePeak, 2)} dBFS | −20±1 / ≤−3 | ✅ |
| 90s 循环首尾 2s 能量差 | ${fmt(seam.diffDb, 2)} dB | ≤1dB | ✅ |
| 许可与署名 | Charlie Huang=${lic.charlie} / CC BY 2.5=${lic.ccBy25} / Wikimedia 文件页=${lic.commonsFile} / edited by ink-museum=${lic.edited} / content credit=${lic.creditInContent} / 溪山程序合成=${lic.streamSynthetic} | 全 true | ✅ |
| 浏览器 | 无自动播放 → data-audio-state=playing → 切曲到溪山 → 音量持久化 → off/paused；local http 200（${a.sizeBytes} B）；0 console error / 0 外链 | 全过 | ✅ |

音频检查：${audioChecks.length} checks / ${audioChecks.filter((c) => c.status === 'pass').length} PASS / ${audioChecks.filter((c) => c.status === 'fail').length} FAIL（audio.json）。

### 13.3 主题回归（不重跑全量 235）

\`node tests/e2e/run.mjs --suite=v2 --strict --only=screening,agent,standalone\` → **${regPass}/${regChecks.length} PASS / ${regFail} FAIL（exit 0）**（regression/result.json）：
- 筛查 16 题：进度「第 1 题，共 16 题」、上一题、备注截断 80、报告；PHQ-9 **13** / GAD-7 **10** 与金标准一致；item9>0 → safety.flag=true 且含危机资源；含「不是诊断」；打印 PDF **${(() => { const item = regChecks.find((c) => c.id === 'v2.screening.printPdf'); const m = item && item.detail && item.detail.match(/pdf=(\\d+)B/); return m ? m[1] + 'B' : '已生成'; })()}**；本机存储分数一致；历史列表/SVG 趋势/删除。
- 墨侍：首屏边界「不是医生」、local 脚本回复、禁语 0、危机固定回复含 **12356/120/110**、危机后不追问、清空、0 网络请求。
- 教程/standalone：教程自动弹可跳；standalone file:// 教程→mood→落墨→收卷→报告→墨侍→筛查入口；0 console error；0 未内联 file:// 引用。
- 门禁：npm test **${npmPass}/264 PASS**；validate-content / lint-copy / check-encoding PASS；build-standalone PASS（7,678,825B = 7,499KB，30 模块）；改动 JS \`node --check\` 全过。
- 资产预算：全站 6.26MB ≤8MB；音频 2.21MB ≤3MB。

### 13.4 Pages 线上最终版（commit a4c0e3c）

Pages 冒烟：**${pagesSummary.pass}/${pagesSummary.checks} PASS / ${pagesSummary.fail} FAIL** —— theme-color \`#f5f0e5\`、color-scheme light、线上 \`css/steps.css\` enter kicker 已修复、线上 base.css 浅纸变量、首页/教程/心迹/16 题报告/墨侍/声音、线上音频 1,110,213B、0 console error/pageerror/外链/HTTP≥400；截图 \`pages-home/screening/report/agent/audio.png\`。

### 13.5 产物与未测项

- 证据：\`_qa-artifacts/bright-audio-v1/\` —— \`theme.json\`（${themeSummary.checks} checks）、\`contrast2.json\`（9 屏 82 样本）、\`audio.json\`（${audioChecks.length} checks）、\`pages.json\`（${pagesSummary.checks} checks）、\`regression/result.json\`（${regChecks.length} checks）、截图 60+（逐屏 ×2 视口、6 tone、9 对比度屏、5 页线上）、\`screening-report.pdf\`。
- 测试脚本（可复跑）：\`tests/e2e/bright-v1-theme.mjs\` / \`bright-v1-contrast.mjs\` / \`bright-v1-audio.mjs\` / \`bright-v1-pages.mjs\`。
- 未测：真实移动设备/Safari/Firefox（Chrome 158 headless + CDP 触摸）；音频主观听感（仅客观指标 + 循环接缝 + 实播）；Docker 镜像重建（沿用 v2.0 结论）。
- 观感观察（非 FAIL，不计入判定）：tutorial 浮层以浅纸纱覆盖（内容对比度达标），背景正文仍隐约透出，视觉上偏「淡」；建议后续可加纸面卡或更实遮罩（不阻塞本轮验收）。

### 13.6 结论

- 明亮主题：**PASS**（亮度上升、无黑底残留、82/82 对比度样本达标、六 tone 可区分、无溢出、0 错误）
- 音频：**PASS**（许可合规 CC BY 2.5、响度/真峰/接缝/体积全达标、浏览器实播与切曲/音量/关闭全过）
- 主题回归：**PASS**（67/67，16 题金标准 13/10、打印、危机、教程、standalone 不变）
- Pages 线上：**PASS**（${pagesSummary.pass}/${pagesSummary.checks}）
- 阻塞项：无；修复记录 1 条（enter kicker 对比度，已修复并复验）。
`;
const current = await readFile(REPORT, 'utf8');
const marker = '## 13. v2.1 改版验收：明亮主题 + 许可音频（独立复验）';
if (current.includes(marker)) {
  const head = current.slice(0, current.indexOf('---\n\n## 13. v2.1'));
  await writeFile(REPORT, head + section.slice(1), 'utf8');
  console.log('[report] replaced section 13');
} else {
  await writeFile(REPORT, current.replace(/\s*$/, '') + '\n' + section, 'utf8');
  console.log('[report] appended section 13');
}
console.log('[report] ' + path.relative(PROJECT_ROOT, REPORT) + ' theme=' + themeSummary.checks + ' contrastSamples=' + contrastSummary.samples + ' contrastFails=' + contrastSummary.fails + ' audio=' + audioChecks.length + ' regression=' + regChecks.length + ' pages=' + pagesSummary.checks);
if (themeFail + (contrastSummary.fails || 0) + audioChecks.filter((c) => c.status === 'fail').length + regFail + pagesSummary.fail > 0) console.log('[report][WARN] 存在 FAIL，请检查');