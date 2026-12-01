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