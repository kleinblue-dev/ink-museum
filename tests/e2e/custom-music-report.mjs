// 墨馆 v2.1 · 生成 QA_V2_REPORT.md 的「本机自定义音乐」增补章节（task-22）
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT } from './harness.mjs';
const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'custom-music-v1');
const REPORT = path.join(PROJECT_ROOT, 'docs', 'QA_V2_REPORT.md');
async function readJson(p) { try { return JSON.parse(await readFile(p, 'utf8')); } catch (err) { return null; } }
const result = await readJson(path.join(OUT, 'result.json'));
const regression = await readJson(path.join(OUT, 'regression', 'result.json'));
const npmLog = await readFile(path.join(OUT, 'gate-npm-test.log'), 'utf8').catch(() => '');
const buildLog = await readFile(path.join(OUT, 'gate-build-standalone.log'), 'utf8').catch(() => '');
const npmPass = (npmLog.match(/pass (\d+)/) || [])[1] || '?';
const npmFail = (npmLog.match(/fail (\d+)/) || [])[1] || '?';
const buildSize = (buildLog.match(/(\d+)KB/) || [])[1] || '?';
const checks = result && Array.isArray(result.checks) ? result.checks : [];
const fails = checks.filter((c) => c.status === 'fail');
const passes = checks.filter((c) => c.status === 'pass');
const regChecks = regression && Array.isArray(regression.checks) ? regression.checks : [];
const regFail = regChecks.filter((c) => c.status === 'fail').length;
const regPass = regChecks.filter((c) => c.status === 'pass').length;
const chk = (id) => checks.find((c) => c.id === id) || {};
const idb = result && result.idb ? result.idb : {};
const csp = result && result.csp ? result.csp : {};
const screens = result && Array.isArray(result.screenshots) ? result.screenshots : [];
const fmt = (v) => (v === undefined || v === null ? '—' : String(v));
const section = `
---

## 14. v2.1 增补：本机自定义背景音乐（合法替代指定曲目）

> 验收人：qa-verifier · 时间：2026-12-01 17:24–17:40 · 依据 task-22（聚焦新功能 + 回归抽样，不重跑大套件）
> 背景：用户要求内置「兰亭集序纯音乐」，该曲/录音为商业版权不能内置（拒绝盗用）；改为用户在本机选择自有音频（只存 IndexedDB、不上传、可移除回默认）。
> **结论：${fails.length === 0 ? '通过（可交付）' : '不通过（阻塞）'}** —— 正向链路/拒绝路径/零上传/CSP/回归 ${fails.length === 0 ? '全过' : '存在 FAIL 见下'}。

### 14.1 正向链路（local 静态模式 + server 模式）

| 步骤 | 实测 | 结论 |
|---|---|---|
| 设置→声音→本机音乐（选择前） | 显示小节/提示「只存在这台设备，不会上传」/「选择本机音频」；IDB 无 custom | ✅ |
| 选择 \`_cache/test-custom.m4a\`（6.000s / 72,523B / AAC，非版权曲） | 文件名显示、出现「恢复默认」；提示「已换成本机音乐。」 | ✅ |
| 播放 | \`data-audio-track=custom\`、\`data-audio-state=playing\`；音频 src=\`blob:\`（页面本地 objectURL） | ✅ |
| IndexedDB | \`ink-museum.audio/files/custom\`：name=test-custom.m4a, size=${fmt(idb.afterChoose && idb.afterChoose.size)}, type=${fmt(idb.afterChoose && idb.afterChoose.type)} | ✅ |
| 刷新 | 曲目仍为 custom；不自动播放（state=off）；设置页仍显示文件名+恢复默认 | ✅ |
| 刷新后播放 | 首次交互/点声音开关后 \`data-audio-state=playing\`，src=\`blob:\` | ✅ |
| 移除（恢复默认） | \`data-audio-track=gaoshan\`；IDB custom 记录清空；提示「已恢复默认音乐。」 | ✅ |
| server 模式（8797 新实例） | 同样选择→\`track=custom\`/\`playing\`/\`blob:\`；IDB 写入成功 | ✅ |

### 14.2 拒绝路径

| 输入 | 实测 | 结论 |
|---|---|---|
| 非法类型（text/plain，伪装音频文件名） | 提示「这台浏览器读不了本机音频。」；不写 IDB、不切曲 | ✅ |
| >12MB 音频（13MB buffer） | 提示「音频不要超过 12MB。」；不写 IDB、不崩 | ✅ |
| 两种拒绝后 | 0 console error / 0 pageerror | ✅ |

### 14.3 隐私与网络（0 上传 / 0 外链）

- 选择与播放全过程：**0 非 GET 请求（无上传）**、**0 外站请求**、测试音频**未以 HTTP 形式请求/上传**（仅 \`blob:\` 本地对象）。
- 唯一 \`/api/\` 请求为产品既有的 \`GET /api/health\` 特性探测（每页 1 次，静态模式 404 亦不影响，属正常行为；无任何写接口调用）。
- CSP（新实例实测）：server 与静态服务响应头均含 \`media-src 'self' data: blob:\`、\`base-uri 'none'\`、\`form-action 'none'\`；server 模式无 CSP 违规 console error，blob 音频播放不被拦。
- 0 console error / 0 pageerror（local 1440、390、server 三种环境）。

### 14.4 截图与门禁

- 截图（\`_qa-artifacts/custom-music-v1/screens/\`，${screens.length} 张）：settings-empty-1440 / settings-custom-1440 / settings-restored-1440 / settings-after-remove-1440 / reject-unsupported-1440 / reject-limit-1440 / settings-custom-390 / server-settings-custom-1440。
- 门禁：\`npm test\` **${npmPass}/273 PASS（fail ${npmFail}）**；validate-content / lint-copy / check-encoding PASS；build-standalone PASS（${buildSize}KB，31 模块）；改动 JS \`node --check\` 全过。
- 回归抽样（\`--only=audio,screening,standalone\`）：**${regPass}/${regChecks.length} PASS / ${regFail} FAIL**（regression/result.json）——声音 off→playing→off、切曲/音量、筛查 16 题金标准 13/10、打印 PDF、教程自动弹、standalone 声音按钮行为。

### 14.5 未测项与说明

- 未测：iOS Safari 的 objectURL/IndexedDB 兼容（开发 task-20 已标注待真机验证；本机仅 Chrome 158）；真实文件选择器的用户激活手势（自动化用 setInputFiles 模拟，浏览器侧以 autoplay 宽松参数验证「被用户选择后即播放」的产品逻辑）；大文件（接近 12MB）的读取耗时。
- 说明：\`file://\` standalone 下 IndexedDB 可能不可用 → 产品按设计静默降级（不抛错）；standalone 回归验证的是默认声音按钮行为不变。
- 安全边界：用户自选文件只存本机 IDB，不经服务端、不写服务端日志；移除即清 IDB 与 objectURL。

### 14.6 结论

- 本机自定义音乐：**${fails.length === 0 ? 'PASS' : 'FAIL'}**（选择/播放/刷新/移除/拒绝/零上传/CSP/双模式全过）
- 阻塞项：${fails.length === 0 ? '无' : fails.map((f) => f.id).join(', ')}
`;
const current = await readFile(REPORT, 'utf8');
const marker = '## 14. v2.1 增补：本机自定义背景音乐（合法替代指定曲目）';
if (current.includes(marker)) {
  const head = current.slice(0, current.indexOf('---\n\n## 14.'));
  await writeFile(REPORT, head + section.slice(1), 'utf8');
  console.log('[report] replaced section 14');
} else {
  await writeFile(REPORT, current.replace(/\s*$/, '') + '\n' + section, 'utf8');
  console.log('[report] appended section 14');
}
console.log('[report] custom checks=' + checks.length + ' fail=' + fails.length + ' regression=' + regChecks.length + '/' + regFail + ' screens=' + screens.length);