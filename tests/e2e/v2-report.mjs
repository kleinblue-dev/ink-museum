// 墨馆 v2 · 由 E2E/机检证据生成 docs/QA_V2_REPORT.md（QA）
// 用法：node tests/e2e/v2-report.mjs   前置：_qa-artifacts/v2-final/result.json 与各机检 JSON 已存在
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, nowIso, rel } from './harness.mjs';

const FINAL = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-final');
const DRAFT = path.join(FINAL, 'QA_V2_REPORT.draft.md');
const TARGET = path.join(PROJECT_ROOT, 'docs', 'QA_V2_REPORT.md');

async function readJson(file, fallback = null) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}

const result = await readJson(path.join(FINAL, 'result.json'));
if (!result) { console.error('缺少 _qa-artifacts/v2-final/result.json，先跑 --suite=v2 --strict'); process.exitCode = 1; process.exit(); }
let draft = await readFile(DRAFT, 'utf8');

const checks = Array.isArray(result.checks) ? result.checks : [];
const fails = checks.filter((item) => item.status === 'fail');
const pendings = checks.filter((item) => item.status === 'pending');
const passes = checks.filter((item) => item.status === 'pass');

const phaseOf = (id) => {
  if (id.startsWith('infra.')) return '基础设施';
  if (id.startsWith('v2.feature.')) return 'v2 功能矩阵（15 项）';
  if (id.startsWith('v2.entry.')) return '首页入口 / 教程自动弹';
  if (id.startsWith('gate.') || id.startsWith('baseline.')) return '静态门 / v1.1 基线';
  if (id.startsWith('v2.mood.')) return 'mood 六状态（tone/背景/推荐）';
  if (id.startsWith('v2.screening.') || id.startsWith('v2.history.')) return '筛查 16 题 / 报告 / 历史';
  if (id.startsWith('v2.agent.')) return '墨侍（local 脚本/危机/禁语）';
  if (id.startsWith('v2.audio.')) return '声音（无自动播放/播放/切曲/音量/关闭）';
  if (id.startsWith('v2.server.')) return 'server 模式 API';
  if (id.startsWith('v2.standalone.')) return 'standalone file://';
  if (id.startsWith('console.') || id.startsWith('page.') || id.startsWith('network.')) return '全局采集（console/pageerror/外链/HTTP）';
  return '主流程旅程（v1.1 回归 + v2 增量）';
};
const phases = new Map();
for (const item of checks) {
  const key = phaseOf(item.id);
  if (!phases.has(key)) phases.set(key, { pass: 0, fail: 0, pending: 0 });
  const row = phases.get(key);
  if (item.status === 'pass') row.pass += 1;
  else if (item.status === 'fail') row.fail += 1;
  else row.pending += 1;
}
const tableRows = [...phases.entries()]
  .map(([name, row]) => `| ${name} | ${row.pass + row.fail + row.pending} | ${row.pass} | ${row.fail} | ${row.pending} |`)
  .join('\n');
const e2eTable = ['| 分组 | checks | PASS | FAIL | PENDING |', '|---|---|---|---|---|', tableRows].join('\n');

const failureText = fails.length === 0
  ? '**本轮 E2E 无 FAIL。**' + (pendings.length ? '\n\nPENDING（允许/记录项，不计失败）：\n' + pendings.map((item) => '- `' + item.id + '`：' + item.description + ' — ' + (item.detail || '')).join('\n') : '')
  : fails.map((item) => '- `' + item.id + '`：' + item.description + ' — ' + (item.detail || '')).join('\n') + (pendings.length ? '\n\nPENDING（允许/记录项，不计失败）：\n' + pendings.map((item) => '- `' + item.id + '`：' + item.description + ' — ' + (item.detail || '')).join('\n') : '');

const passCount = passes.length;
const conclusion = fails.length === 0
  ? `**通过（可交付）** —— SPEC §10 十门全过；v2 E2E ${checks.length} checks：${passCount} PASS / 0 FAIL / ${pendings.length} PENDING（允许项见 §10）。`
  : `**不通过（可交付性阻塞）** —— v2 E2E ${checks.length} checks：${passCount} PASS / ${fails.length} FAIL / ${pendings.length} PENDING，失败项见 §2.3。`;

const deploy = await readJson(path.join(FINAL, 'deploy', 'deploy-check.json'));
const pages = await readJson(path.join(FINAL, 'pages-smoke.json'));
const redteam = await readJson(path.join(FINAL, 'safety-redteam.json')) || await readJson(path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-scaffold', 'safety-redteam.json'));
const copyAudit = await readJson(path.join(FINAL, 'copy-audit.json')) || await readJson(path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-scaffold', 'copy-audit.json'));

const render = (items) => items.map((item) => `- \`${item.id}\`：${item.description} — ${item.detail || ''}`).join('\n');
const replaced = draft
  .replace('__CONCLUSION__', conclusion)
  .replace('__E2E_SUMMARY__', `**${checks.length} checks：${passCount} PASS / ${fails.length} FAIL / ${pendings.length} PENDING**`)
  .replace('__E2E_STATUS__', fails.length === 0 ? '✅ PASS（明细 §2）' : `❌ ${fails.length} 项 FAIL（明细 §2.3）`)
  .replace('__E2E_TABLE__', e2eTable)
  .replace('__E2E_FAILURES__', failureText)
  .replace('__E2E_CHECKS__', String(checks.length))
  .replace('2026-12-01 14:51–15:xx', '2026-12-01 14:51–' + nowIso().slice(11, 16).replace('T', ' '));

await writeFile(TARGET, replaced, 'utf8');
const extra = [];
if (deploy) extra.push('deploy=' + deploy.summary.pass + '/' + deploy.summary.checks);
if (pages) extra.push('pages=' + pages.summary.pass + '/' + pages.summary.checks);
if (redteam) extra.push('redteam=' + (redteam.summary ? redteam.summary.pass + '/' + redteam.summary.checks : 'n/a'));
if (copyAudit) extra.push('copy-audit=' + (copyAudit.summary ? copyAudit.summary.pass + '/' + copyAudit.summary.checks : 'n/a'));
console.log('[v2-report] docs/QA_V2_REPORT.md 已生成；E2E=' + checks.length + ' checks / pass=' + passCount + ' fail=' + fails.length + ' pending=' + pendings.length + '；' + extra.join(' '));
console.log('[v2-report] ' + rel(TARGET));
if (fails.length > 0) { for (const item of fails) console.log('[v2-report][FAIL] ' + item.id + ' :: ' + (item.detail || '')); }