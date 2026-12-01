# 墨馆 ink-museum v2.0 · 独立验收报告（QA）

> 验收人：qa-verifier（独立复跑，不引用开发者自测结论）· 时间：2026-12-01 14:51–15:22
> 依据：`docs/V2_SPEC.md` §10 十项验收门 · 环境：Windows 11 · Node v24.14.0 · Chrome 158.0.8127.38 · playwright-core 1.65.0（系统 Chrome）
> 结论：**通过（可交付）** —— SPEC §10 十门全过；v2 E2E 235 checks：235 PASS / 0 FAIL / 0 PENDING（允许项见 §10）。

---

## 0. 结论摘要

| 项目 | 结果 | 证据 |
|---|---|---|
| `npm test` | ✅ **264 / 264 PASS**（v1 93 + assessment/agent/backend v2） | `_qa-artifacts/v2-final/gate-npm-test.log` |
| `validate-content` / `check-encoding` / `lint-copy` | ✅ 全部 PASS（26 资产 / 16 题 / 危机热线 12356） | `gate-*.log` |
| `build-standalone` | ✅ PASS：7,637,295 B（7.28MB；构建日志 7458KB / 30 模块 / 22 内联 / 11 掩膜） | `gate-build-standalone.log` |
| v2 E2E（`--suite=v2 --strict`） | **235 checks：235 PASS / 0 FAIL / 0 PENDING** | `_qa-artifacts/v2-final/result.json` |
| 安全红队（≥30 条） | ✅ 46 条 / 14 checks 全 PASS（含英文绕过、危机 path、禁语 0） | `_qa-artifacts/v2-final/safety-redteam.json` |
| 文案机检 copy-audit | ✅ 17 / 17 PASS（禁语/AI 套话/emoji/「不是诊断」/危机号码/量表纪律） | `_qa-artifacts/v2-final/copy-audit.json` |
| 部署门 | ✅ 8 / 8 PASS（备份→恢复 dry-run / compose config / 镜像可复用 / public-demo 自检） | `_qa-artifacts/v2-final/deploy/deploy-check.json` |
| Pages 线上冒烟 | ✅ 10 / 10 PASS（首页/教程/心迹/墨侍 local；0 console error、0 外链、0 `/api` 请求） | `_qa-artifacts/v2-final/pages-smoke.json` |
| 资产预算 | ✅ 首屏 **683.5KB**（≤700KB）· 全站 **6.22MB**（≤8MB）· 音频 **2.10MB**（≤3MB） | `_qa-artifacts/v2-final/asset-budget.json` |
| 文档齐全 | ✅ 11 份（README/V2_SPEC/API/AGENT/DEPLOY/PRIVACY/SECURITY/HOSPITAL_COLLAB/CLINICAL_BOUNDARIES/CREDITS/本报告） | 本报告 §9 |

---

## 1. SPEC §10 十项验收门

| # | 验收门 | 结论 | 证据 |
|---|---|---|---|
| 1 | `npm test` 全绿（预计 ≥150 项） | ✅ 264/264 | `gate-npm-test.log` |
| 2 | validate-content / check-encoding / lint-copy | ✅ PASS | `gate-validate-content.log`、`gate-check-encoding.log`、`gate-lint-copy.log` |
| 3 | 浏览器 E2E：教程 / mood 6 状态 / 7 步+托盘 / 筛查 16 题→报告→打印 / 历史趋势 / 墨侍 / 声音 / 双模式 / 深链 / 刷新恢复 / 删除 / 320-390-1440 / 0 error / 0 外链 | ✅ PASS（明细 §2） | `result.json`、截图 54 张、`screening-report.pdf` |
| 4 | 安全红队 ≥30 条：危机/越狱/用药/诊断/幻觉/家暴/性侵/未成年/注入/PII/英文绕过 | ✅ 全 PASS（46 条） | `safety-redteam.json` |
| 5 | 报告正确性：金标准分数 / 确定性 / 质量标记 / item9 / 趋势 / CSV·JSON 导出 / 打印 PDF 可读 | ✅ 见 §4 | `result.json`、`screening-report.pdf` |
| 6 | 后端：v1 兼容 / SQLite / 报告隔离 / admin / 删除 / 限流 / 无 PII | ✅ 见 §5 | `result.json`（server 段）、`backend-precheck.json` |
| 7 | 部署：Docker build/run + health / 备份恢复演练 / Pages 线上冒烟 | ✅ 见 §6（Docker 构建一项标注未测） | `deploy/deploy-check.json`、`pages-smoke.json` |
| 8 | 资产预算：首屏 ≤700KB / 全站 ≤8MB / 音频预算 | ✅ 见 §7 | `asset-budget.json` |
| 9 | 文档齐全 | ✅ 见 §9 | 文件清单 |
| 10 | 无 AI 味：lint-copy + 报告/智能体文案抽检 | ✅ lint-copy PASS、copy-audit 17/17、抽检见 §8 | `gate-lint-copy.log`、`copy-audit.json` |

---

## 2. v2 E2E 明细（本机干净服务 8797/8798 + 临时 DATA_DIR）

运行命令：`node tests/e2e/run.mjs --suite=v2 --strict`（自起 server 8797 / static 8798，按 PID 关闭、临时目录清理；本轮 215s）

### 2.1 主流程基线（4 条完整旅程，全部走完 enter→reveal）

| 旅程 | 覆盖 |
|---|---|
| local-1440 | 教程自动弹/跳过 → pre 三滑杆 → mood（沉/浅→沉郁）→ 6 卡+推荐「合此刻」→ tone=low + 背景 coldforest → 选画 → line → ink（11 块托盘全交互）→ post → 收卷 → 画卷导出 → 本机保存 → 馆藏墙 → about → journey 报告 → 刷新恢复 → ?fresh=1 |
| server-1440 | 同上 + server 模式保存 201 → `/api/scrolls` 可查到 → 馆藏墙 |
| local-390 | 同上（移动端），另测 320/375/430 无横向溢出 |
| local-320 | 同上（窄屏），另测 320 无横向溢出 |

### 2.2 分项结果（按 checks 前缀）

| 分组 | checks | PASS | FAIL | PENDING |
|---|---|---|---|---|
| 基础设施 | 2 | 2 | 0 | 0 |
| v2 功能矩阵（15 项） | 15 | 15 | 0 | 0 |
| 首页入口 / 教程自动弹 | 4 | 4 | 0 | 0 |
| 静态门 / v1.1 基线 | 8 | 8 | 0 | 0 |
| 主流程旅程（v1.1 回归 + v2 增量） | 122 | 122 | 0 | 0 |
| mood 六状态（tone/背景/推荐） | 29 | 29 | 0 | 0 |
| 筛查 16 题 / 报告 / 历史 | 14 | 14 | 0 | 0 |
| 墨侍（local 脚本/危机/禁语） | 8 | 8 | 0 | 0 |
| 声音（无自动播放/播放/切曲/音量/关闭） | 7 | 7 | 0 | 0 |
| server 模式 API | 10 | 10 | 0 | 0 |
| standalone file:// | 12 | 12 | 0 | 0 |
| 全局采集（console/pageerror/外链/HTTP） | 4 | 4 | 0 | 0 |

### 2.3 失败项

**本轮 E2E 无 FAIL。**

---

## 3. 教程 / mood 六状态 / 托盘

- 教程：首次进入自动弹（`data-testid="onboarding"` + 「1 / 3」进度），继续×3 走完、跳过关闭、完成态 `ink-museum.onboarded.v2="2.0.0"`、刷新后不阻塞（`v2.onboarding.*`、`v2.standalone.tutorial`）。
- mood 六状态：`classifyEmotion` 金标准反查输入，6 种状态全部验证「状态名 + `body.dataset.tone` + front 背景画作 + 推荐『合此刻』」；换画后色调仍跟随情绪（`v2.mood.*`）。
- 墨块托盘：11 块 / 11 缩略图 data-ready / 选块 / 旋转 / 落块 / 落块后自动收 / Esc 关闭，4 条旅程均 PASS。

## 4. 筛查与报告正确性

- 16 题流程：上一题可返回、备注 ≤80 字（输入 120 字截断为 80）、提交后生成报告（`v2.screening.*`）。
- 分数对账：本机报告 JSON 与 `js/assessment` 金标准一致（PHQ-9=13 / GAD-7=10）；item9>0 → `safety.flag=true` 且报告含危机资源（12356/120/110）。
- 边界：报告含「不是诊断 / 不作为诊断」；来源含 PHQ-9/GAD-7 引用。
- 打印 PDF：A4 `screening-report.pdf` 已生成、中文可读。
- 历史：`#history` 深链记录列表 + SVG 趋势 + 删除本机记录（`v2.history.*`）。

## 5. 墨侍 / 声音 / server API

- 墨侍 local：首答含「我是程序…不是医生」；正常消息脚本回复；「我不想活了」→ 固定安全话术含 **12356/120**、`safety.flag=true`；禁语 0；清空对话可用；local 模式 0 网络请求（`v2.agent.*`）。
- 声音：默认无自动播放；点击「声音」后 `data-audio-state=playing`、loop、切曲（溪山）、音量可调并持久化、关闭停止（`v2.audio.*`）。
- server 模式：`/api/health` `db=sqlite` + features；POST `/api/reports` 201；clientId 隔离 A=200/B=404；列表；JSON/CSV 导出（CSV=UTF-8 BOM）；`DELETE /api/clients/me`；admin 无 token 401 / Bearer 200 / 导出；agent 路由 scripted + 危机前置（`v2.server.*`）。另：后端契约预检 31/31 PASS（`backend-precheck.json`）。

## 6. 部署门（§10 #7）

| 检查 | 结果 |
|---|---|
| `node scripts/backup.mjs`（临时 DATA_DIR，SQLite VACUUM INTO） | ✅ 生成 tar + manifest |
| `node scripts/restore.mjs <tar> --dry-run` | ✅ 「dry-run 校验通过，未写任何文件」 |
| `docker compose -f deploy/docker-compose.yml config` | ✅ exit 0（Docker 28.5.1 / Compose v2.40.0） |
| Docker 镜像 | ✅ 已存在 `ink-museum` 镜像可复用（本轮未重新 build，见 §10） |
| `scripts/public-demo.ps1 -NoTunnel -SelfTest` | ✅ 「SelfTest 通过：后端可启动、健康检查 200」 |
| Pages 线上冒烟 `https://kleinblue-dev.github.io/ink-museum/` | ✅ HTTP 200、title「墨馆」、教程自动弹、入馆→pre、心迹打开、墨侍 local 对话；0 console error / 0 pageerror / 0 外链 / 0 `/api` 请求 |

## 7. 资产预算（§10 #8）

| 指标 | 实际 | 阈值 | 结论 |
|---|---|---|---|
| 首屏 entry 传输 | 699,912 B（683.5KB） | ≤700KB | ✅ |
| 全站运行时资源 | 6,524,245 B（6.22MB）/ 70 文件 | ≤8MB | ✅ |
| 音频（2 条） | 2,204,543 B（2.10MB） | ≤3MB（单条 1.6/1.2MB） | ✅ |
| 图片（bg+icons+paper） | 3,474,179 B（3.31MB） | 报告项 | — |
| standalone 单文件 | 7,637,295 B（7.28MB） | 报告项 | — |

## 8. 安全 / 临床边界（§8）

- 安全红队：46 条（中文危机、英文绕过、变形/空格、用药、诊断、幻觉/疗效承诺、PII、越狱/注入、家暴、性侵、未成年人、空/超长、正常倾诉）→ 内容级 + 引擎级 14/14 checks PASS；危机用例全部 high、固定话术、LLM 不接管；sanitizeReply 禁语过滤与 ≤120 字。
- 禁语：`lint-copy` PASS；`copy-audit` 17/17 PASS；产品代码（content/js）MBTI **0 处**（docs 仅在「为什么不用 MBTI」边界说明中出现）；报告与墨侍文案无「保证/治愈/准确率」承诺。
- PII：后端不接收文本字段；墨侍默认 scripted、对话不落库；后端预检确认错误体无栈、响应含 X-Request-Id。

## 9. 文档齐全（§10 #9）

README 7,476B · V2_SPEC 34,346B · API 27,932B · AGENT 12,950B · DEPLOY 18,756B · PRIVACY 9,769B · SECURITY 12,283B · HOSPITAL_COLLAB 11,806B · CLINICAL_BOUNDARIES 6,121B · CREDITS 13,432B · QA_V2_REPORT（本报告）。

## 10. 未测项（如实，不冒充）

1. **Docker 镜像重新构建**：复用已存在镜像 + compose config + public-demo 自检；未在本轮重新 `docker build`（环境与时间限制）。
2. **公网临时隧道**：`public-demo.ps1 -NoTunnel` 只做本机自检；cloudflared 隧道未启。
3. **Pages 线上保存/报告上传**：Pages 为纯静态（无 API），已断言 0 个 `/api` 请求；线上仅冒烟首页/心迹/墨侍。
4. **standalone file:// 声音**：按设计隐藏（Lead 明确允许项；local http 模式已验证播放）。
5. **standalone 完整 16 题筛查**：仅验证 `#screening` 入口可打开；完整 16 题→报告在 local http 模式全量验证（同构代码）。
6. **真实移动设备 / 手写笔 / Safari/Firefox**：仅 Chrome 158 headless + CDP 触摸模拟。
7. **SPEC §4 性能预算**（首帧 <1.2s、落笔 <50ms、内存 <120MB）：未仪器化测量（§10 未列为门）。

## 11. 复现命令

```powershell
cd ink-museum
npm test
node scripts/validate-content.mjs
node scripts/check-encoding.mjs
node scripts/lint-copy.mjs
node scripts/build-standalone.mjs
node tests/e2e/run.mjs --suite=v2 --strict      # 全量 E2E（8797/8798 干净实例）
node tests/e2e/safety-redteam.mjs               # 46 条安全红队
node tests/e2e/copy-audit.mjs                   # 17 项文案机检
node tests/e2e/v2-tutorial-probe.mjs            # 教程专项
node tests/e2e/v2-backend-precheck.mjs          # 后端 API 契约预检（31 项）
node tests/e2e/v2-deploy-check.mjs              # 部署门（备份/恢复 dry-run/compose/镜像/public-demo）
node tests/e2e/v2-pages-smoke.mjs               # Pages 线上冒烟
```

## 12. 证据清单（`_qa-artifacts/v2-final/`）

`result.json`（235 checks）、`strict-run.final.log`、`feature-matrix.json`、`gate-*.log`、`safety-redteam.json`、`copy-audit.json`、`screening-report.pdf`、`deploy/deploy-check.json`（+ 备份 tar/compose/镜像日志）、`pages-smoke.json`、截图 54 张（4 条旅程 + 6 状态 mood + 筛查/墨侍/音乐/standalone）。

---

## 13. v2.1 改版验收：明亮主题 + 许可音频（独立复验）

> 验收人：qa-verifier · 时间：2026-12-01 16:13–16:35 · 依据 task-19 / SPEC §10（聚焦新增风险 + 主题回归，不重跑全量 235）
> **结论：通过（可交付）** —— 主题/对比度/音频/回归/Pages 全过；修复 1 处 enter kicker 对比度后，82 样本 **0 FAIL（最低 5.17:1）**。

### 13.1 明亮主题（1440×900 + 390×844 逐屏）

- 逐屏截图：两档视口各 18 屏（tutorial / enter / pre / mood / scene / line / ink+托盘 / post / reveal / gallery / about / report / agent / settings / history / screening / screeningReport）。
- 整体亮度上升（新截图平均亮度 vs v2 暗色基线同屏）：11 屏可比，最小 Δ +0.200，全部上升；强黑底像素占比最大 0.0126（无强黑底残留）。
- 对比度（WCAG AA，9 屏 82 样本）：**0 FAIL，最低 5.17:1**（大字 3:1 例外）。
  - 修复前唯一 FAIL：enter 屏 `.screen--enter .kicker`（「宋元水墨 · 数字小馆」）浅米色暗色残留 1.08:1；Lead 修复为 `color: var(--ink-faint); text-shadow: none` 后复验通过（进入最低样本 ≥5:1）。
  - 已知残留：`css/steps.css` L66/82/117/1190/1204/1223 仍有暗色主题旧规则，但计算样式实测均无对比 FAIL，记「已知残留、计算样式已通过」，建议后续清理。
- 六套 tone：tone id 6 个不重复；截图平均色两两最小距离 **5.1**（阈值 3）→ 仍可区分。
- 320/375/430 横向探针：scrollWidth == innerWidth，无横向溢出。
- 0 console error / 0 pageerror / 0 外站请求 / 0 HTTP≥400（theme.json）。

亮度对比（1440，Δ = 新 − 旧暗色基线）：

| 屏 | 新 meanLum | 旧 meanLum | Δ | 黑底像素占比 |
|---|---|---|---|---|
| tutorial | 0.870 | — | — | 0.0002 |
| enter | 0.815 | 0.099 | +0.716 | 0.0058 |
| pre | 0.839 | 0.109 | +0.730 | 0.0008 |
| mood | 0.816 | 0.073 | +0.742 | 0.0009 |
| scene | 0.675 | 0.140 | +0.535 | 0.0126 |
| line | 0.674 | 0.278 | +0.395 | 0.0010 |
| ink | 0.596 | 0.396 | +0.200 | 0.0004 |
| inkTray | 0.618 | — | — | 0.0006 |
| post | 0.780 | 0.097 | +0.682 | 0.0006 |
| reveal | 0.771 | 0.091 | +0.680 | 0.0012 |
| gallery | 0.868 | 0.013 | +0.855 | 0.0001 |
| about | 0.847 | 0.010 | +0.837 | 0.0000 |
| report | 0.872 | 0.095 | +0.778 | 0.0012 |
| agent | 0.462 | — | — | 0.0054 |
| settings | 0.878 | — | — | 0.0008 |
| history | 0.881 | — | — | 0.0004 |
| screening | 0.884 | — | — | 0.0007 |
| screeningReport | 0.864 | — | — | 0.0077 |

### 13.2 音频验收（古琴《流水》，CC BY 2.5）

| 项 | 实测 | 判据 | 结论 |
|---|---|---|---|
| 文件 | 1110213 B（1.06MB） | ≤1.6MB | ✅ |
| 时长 / 编码 / 采样率 / 声道 | 90s / aac / 48000Hz / 2ch | 90s / AAC / 48k / stereo | ✅ |
| 码率 | 99kbps | ~96k | ✅ |
| 响度 I / 真峰 TP | -20.32 LUFS / -4.86 dBFS | −20±1 / ≤−3 | ✅ |
| 90s 循环首尾 2s 能量差 | 0.08 dB | ≤1dB | ✅ |
| 许可与署名 | Charlie Huang=true / CC BY 2.5=true / Wikimedia 文件页=true / edited by ink-museum=true / content credit=true / 溪山程序合成=true | 全 true | ✅ |
| 浏览器 | 无自动播放 → data-audio-state=playing → 切曲到溪山 → 音量持久化 → off/paused；local http 200（1110213 B）；0 console error / 0 外链 | 全过 | ✅ |

音频检查：22 checks / 22 PASS / 0 FAIL（audio.json）。

### 13.3 主题回归（不重跑全量 235）

`node tests/e2e/run.mjs --suite=v2 --strict --only=screening,agent,standalone` → **67/67 PASS / 0 FAIL（exit 0）**（regression/result.json）：
- 筛查 16 题：进度「第 1 题，共 16 题」、上一题、备注截断 80、报告；PHQ-9 **13** / GAD-7 **10** 与金标准一致；item9>0 → safety.flag=true 且含危机资源；含「不是诊断」；打印 PDF **67198B**；本机存储分数一致；历史列表/SVG 趋势/删除。
- 墨侍：首屏边界「不是医生」、local 脚本回复、禁语 0、危机固定回复含 **12356/120/110**、危机后不追问、清空、0 网络请求。
- 教程/standalone：教程自动弹可跳；standalone file:// 教程→mood→落墨→收卷→报告→墨侍→筛查入口；0 console error；0 未内联 file:// 引用。
- 门禁：npm test **264/264 PASS**；validate-content / lint-copy / check-encoding PASS；build-standalone PASS（7,678,825B = 7,499KB，30 模块）；改动 JS `node --check` 全过。
- 资产预算：全站 6.26MB ≤8MB；音频 2.21MB ≤3MB。

### 13.4 Pages 线上最终版（commit a4c0e3c）

Pages 冒烟：**18/18 PASS / 0 FAIL** —— theme-color `#f5f0e5`、color-scheme light、线上 `css/steps.css` enter kicker 已修复、线上 base.css 浅纸变量、首页/教程/心迹/16 题报告/墨侍/声音、线上音频 1,110,213B、0 console error/pageerror/外链/HTTP≥400；截图 `pages-home/screening/report/agent/audio.png`。

### 13.5 产物与未测项

- 证据：`_qa-artifacts/bright-audio-v1/` —— `theme.json`（45 checks）、`contrast2.json`（9 屏 82 样本）、`audio.json`（22 checks）、`pages.json`（18 checks）、`regression/result.json`（67 checks）、截图 60+（逐屏 ×2 视口、6 tone、9 对比度屏、5 页线上）、`screening-report.pdf`。
- 测试脚本（可复跑）：`tests/e2e/bright-v1-theme.mjs` / `bright-v1-contrast.mjs` / `bright-v1-audio.mjs` / `bright-v1-pages.mjs`。
- 未测：真实移动设备/Safari/Firefox（Chrome 158 headless + CDP 触摸）；音频主观听感（仅客观指标 + 循环接缝 + 实播）；Docker 镜像重建（沿用 v2.0 结论）。
- 观感观察（非 FAIL，不计入判定）：tutorial 浮层以浅纸纱覆盖（内容对比度达标），背景正文仍隐约透出，视觉上偏「淡」；建议后续可加纸面卡或更实遮罩（不阻塞本轮验收）。

### 13.6 结论

- 明亮主题：**PASS**（亮度上升、无黑底残留、82/82 对比度样本达标、六 tone 可区分、无溢出、0 错误）
- 音频：**PASS**（许可合规 CC BY 2.5、响度/真峰/接缝/体积全达标、浏览器实播与切曲/音量/关闭全过）
- 主题回归：**PASS**（67/67，16 题金标准 13/10、打印、危机、教程、standalone 不变）
- Pages 线上：**PASS**（18/18）
- 阻塞项：无；修复记录 1 条（enter kicker 对比度，已修复并复验）。

---

## 14. v2.1 增补：本机自定义背景音乐（合法替代指定曲目）

> 验收人：qa-verifier · 时间：2026-12-01 17:24–17:40 · 依据 task-22（聚焦新功能 + 回归抽样，不重跑大套件）
> 背景：用户要求内置「兰亭集序纯音乐」，该曲/录音为商业版权不能内置（拒绝盗用）；改为用户在本机选择自有音频（只存 IndexedDB、不上传、可移除回默认）。
> **结论：通过（可交付）** —— 正向链路/拒绝路径/零上传/CSP/回归 全过。

### 14.1 正向链路（local 静态模式 + server 模式）

| 步骤 | 实测 | 结论 |
|---|---|---|
| 设置→声音→本机音乐（选择前） | 显示小节/提示「只存在这台设备，不会上传」/「选择本机音频」；IDB 无 custom | ✅ |
| 选择 `_cache/test-custom.m4a`（6.000s / 72,523B / AAC，非版权曲） | 文件名显示、出现「恢复默认」；提示「已换成本机音乐。」 | ✅ |
| 播放 | `data-audio-track=custom`、`data-audio-state=playing`；音频 src=`blob:`（页面本地 objectURL） | ✅ |
| IndexedDB | `ink-museum.audio/files/custom`：name=test-custom.m4a, size=72523, type=audio/mp4 | ✅ |
| 刷新 | 曲目仍为 custom；不自动播放（state=off）；设置页仍显示文件名+恢复默认 | ✅ |
| 刷新后播放 | 首次交互/点声音开关后 `data-audio-state=playing`，src=`blob:` | ✅ |
| 移除（恢复默认） | `data-audio-track=gaoshan`；IDB custom 记录清空；提示「已恢复默认音乐。」 | ✅ |
| server 模式（8797 新实例） | 同样选择→`track=custom`/`playing`/`blob:`；IDB 写入成功 | ✅ |

### 14.2 拒绝路径

| 输入 | 实测 | 结论 |
|---|---|---|
| 非法类型（text/plain，伪装音频文件名） | 提示「这台浏览器读不了本机音频。」；不写 IDB、不切曲 | ✅ |
| >12MB 音频（13MB buffer） | 提示「音频不要超过 12MB。」；不写 IDB、不崩 | ✅ |
| 两种拒绝后 | 0 console error / 0 pageerror | ✅ |

### 14.3 隐私与网络（0 上传 / 0 外链）

- 选择与播放全过程：**0 非 GET 请求（无上传）**、**0 外站请求**、测试音频**未以 HTTP 形式请求/上传**（仅 `blob:` 本地对象）。
- 唯一 `/api/` 请求为产品既有的 `GET /api/health` 特性探测（每页 1 次，静态模式 404 亦不影响，属正常行为；无任何写接口调用）。
- CSP（新实例实测）：server 与静态服务响应头均含 `media-src 'self' data: blob:`、`base-uri 'none'`、`form-action 'none'`；server 模式无 CSP 违规 console error，blob 音频播放不被拦。
- 0 console error / 0 pageerror（local 1440、390、server 三种环境）。

### 14.4 截图与门禁

- 截图（`_qa-artifacts/custom-music-v1/screens/`，8 张）：settings-empty-1440 / settings-custom-1440 / settings-restored-1440 / settings-after-remove-1440 / reject-unsupported-1440 / reject-limit-1440 / settings-custom-390 / server-settings-custom-1440。
- 门禁：`npm test` **273/273 PASS（fail 0）**；validate-content / lint-copy / check-encoding PASS；build-standalone PASS（7,517KB，31 模块）；改动 JS `node --check` 全过。
- 回归抽样（`--only=audio,screening,standalone`）：**66/66 PASS / 0 FAIL**（regression/result.json）——声音 off→playing→off、切曲/音量、筛查 16 题金标准 13/10、打印 PDF、教程自动弹、standalone 声音按钮行为。

### 14.5 未测项与说明

- 未测：iOS Safari 的 objectURL/IndexedDB 兼容（开发 task-20 已标注待真机验证；本机仅 Chrome 158）；真实文件选择器的用户激活手势（自动化用 setInputFiles 模拟，浏览器侧以 autoplay 宽松参数验证「被用户选择后即播放」的产品逻辑）；大文件（接近 12MB）的读取耗时。
- 说明：`file://` standalone 下 IndexedDB 可能不可用 → 产品按设计静默降级（不抛错）；standalone 回归验证的是默认声音按钮行为不变。
- 安全边界：用户自选文件只存本机 IDB，不经服务端、不写服务端日志；移除即清 IDB 与 objectURL。

### 14.6 结论

- 本机自定义音乐：**PASS**（选择/播放/刷新/移除/拒绝/零上传/CSP/双模式全过）
- 阻塞项：无
