# 墨馆 ink-museum v2.1 · 增量 PRD（上线就绪）

| 项 | 值 |
|---|---|
| 版本 | v2.1.0（基线 v2.0.0，源码快照 commit `657aead`） |
| 日期 / 作者 | 2026-12-02 · 许清楚（Xu）· 产品经理 |
| 类型 | 简单 PRD（增量；不做竞品分析） |
| Language | 简体中文（英文标识符保持原样） |
| Programming Language | 沿用：原生 ES Module 前端（无构建）+ 零 npm 依赖 Node ≥22.5（`node:sqlite`）+ SQLite |
| Project Name | `ink-museum` |
| 原始需求复述 | 「基于现有需求和代码，梳理核心功能、用户流程与缺失项，补齐关键业务功能和交互细节，优化代码结构、异常处理与数据校验，完善权限控制、安全、性能和日志监控，补充必要测试，并整理部署配置与上线前检查清单。信息不足时做出合理假设并说明，最终交付稳定、可维护、可发布的完整实现。」 |
| 输入 | `README.md`、`docs/PRODUCTION_READINESS.md`、`docs/V2_SPEC.md`、`docs/API.md`、`docs/CLINICAL_BOUNDARIES.md`、`docs/PRIVACY.md`、`docs/SECURITY.md`、`docs/QA_V2_REPORT.md`、`docs/DEPLOY.md`，以及 `server/*.mjs`、`js/*.js`、`deploy/*`、`scripts/*` 源码（只读核查） |

---

## 1. 一句话目标与版本定位

**在不动临床红线、不引入 PII、不破坏 v1 `/api/scrolls*` 兼容与现有 273 项测试的前提下，把 v2.0.0 从「可演示、可私有部署的原型」补齐为「可小范围公开内测」的稳定可发布版本（v2.1.0）。**

| 维度 | v2.1 是 | v2.1 不是 |
|---|---|---|
| 产品 | 自我观察 + 标准化筛查（PHQ-9/GAD-7）+ 可打印报告的网页应用；匿名 clientId；默认本机 | 医疗器械、诊断/治疗工具；不宣称准确率 |
| 账号 | 匿名 `clientId`（不收集 PII）；本期不引入手机号/邮箱/实名 | 登录体系、多设备同步（见 §4 P2 评估） |
| 后端 | 单实例 SQLite；管理端令牌鉴权；可观测（结构化日志/健康/指标） | 多实例、Postgres、Redis 限流 |
| 墨侍 | `scripted` 默认；LLM 仅本机可选 | 公网启用第三方 LLM |
| 发布形态 | 自托管（Docker / systemd + nginx）+ GitHub Pages 静态本机模式 | iOS/Android 原生、小程序、应用商店 |
| 商业化 | 无 | 支付/会员/多语言 |

**不变的红线（摘自 CLINICAL_BOUNDARIES / SPEC §8，本期所有需求不得触碰）**：PHQ-9/GAD-7 条目、选项、计分带、质量阈值（`too_fast` / `straight_line`）、危机关键词表一律不改；「筛查不是诊断」口径不变；危机 → 固定资源 12356/120/110、不让 LLM 接管；墨侍不是医生；报告确定性（同输入同 `generatedAt` 逐字节相同）。

---

## 2. 核心功能梳理

### 2.1 现有功能清单（v2.0.0）

| 模块 | 用户价值 | 关键实现 | 当前状态 |
|---|---|---|---|
| 入馆 + 新手教程 | 首次 3 步知道「这是什么、不是诊断、数据在哪」；可跳过/重看 | `js/onboarding.js`、`content/onboarding.js`；`ink-museum.onboarded.v2` | 已验收（E2E 教程自动弹/跳过/重看） |
| 墨馆 7 步（pre → mood → scene → line → ink → post → reveal） | 5–8 分钟：看一眼此刻 → 合此刻的墨境 → 落一笔墨 → 收一卷画 | `js/journey.js`（1733 行，单闭包）、`js/mood.js`、`js/ink/engine.js`、`content/emotions.js`、`css/tones.css` | 已验收（4 条完整旅程 122 checks；6 情绪状态 29 checks） |
| 收卷 / 画卷导出 / 馆藏 | 带走一卷画；存本机馆藏（最多 6 条）或云端 | `js/export.js`、`js/gallery.js`、`js/api.js`、`POST /api/scrolls`（幂等、限流 6/10min） | 已验收；v1 API 完全兼容 |
| 心迹筛查 | 16 题 + 睡眠影响 + 备注 → 标准化筛查报告 | `js/screening.js`、`js/assessment/*`、`content/instruments.js` | 已验收（金标准 13/10；缺题拦截；备注 ≤80 字） |
| 报告 / 打印 / 导出 | 可打印 A4 报告、PDF、JSON 导出、复制摘要；「筛查不是诊断」+ 危机资源 | `js/report-ui.js`、`css/print.css`、`GET /api/reports/:id/export` | 已验收；报告确定性快照测试 |
| 历史与趋势 | 最近 12 次 PHQ-9/GAD-7 折线；本机 + 云端（server 模式）；删除本机记录 | `js/history.js`、`GET /api/reports?limit` | 已验收 |
| 墨侍 | 安全陪聊；危机固定转介；对话只留本机 | `js/agent-ui.js`、`js/agent/*`、`server/agent-bridge.mjs`、`server/agent/*`、`POST /api/agent/chat` | 已验收（安全红队 46 条全过） |
| 声音 | 两条环境声 + 本机自定义音乐（IndexedDB，不上传） | `js/audio.js`、`js/audio-custom.js`、`content/audio.js` | 已验收（许可 CC BY 2.5；22/43 checks） |
| 设置 | 声音/教程/清空本机记录/删除云端数据（server 模式，双击确认）/版本/隐私 | `js/settings.js` | 已验收；**缺口**见 §3（无导出全部、删除失败静默） |
| 后端 API | 报告/历史/导出/删除/墨侍/管理（stats/export/purge） | `server/app.mjs`、`routes-v2.mjs`、`store.mjs`、`db.mjs`、`reports.mjs` | 112 项后端测试通过；校验矩阵完整（400/401/404/405/413/415/429） |
| 管理端 | 仅 API（curl）；无 UI；单一 `ADMIN_TOKEN`；常量时间比较；审计写库 | `routes-v2.mjs` `requireAdmin`、`store.insertAudit`（`listAudit` 已有 SQL 无端点） | **缺口**：无失败限流、无审计/安全事件查询端点、无只读角色 |
| 部署套件 | Docker（非 root + HEALTHCHECK）、compose（json-file 轮转）、nginx（TLS/HSTS/gzip）、systemd（加固）、备份/恢复脚本、CI 源文件（在 `deploy/`） | `deploy/*`、`scripts/backup.mjs`、`scripts/restore.mjs` | **缺口**：`.github/workflows/` 不存在；无 timer 单元；无 logrotate；无恢复演练脚本 |
| 测试与门禁 | `npm test` 273/273；validate-content / check-encoding / lint-copy；E2E 235 checks | `tests/unit`、`server/tests`、`tests/e2e` | 通过；**缺口**：无行数/体积预算门禁；Docker build 未在 CI 跑 |
| 日志与监控 | 文本访问日志（仅 `/api/*`）；错误 `console.error` 带栈；`X-Request-Id` 回显 | `server/app.mjs` L361–366、`http-util.mjs` `sendUnknownError` | **缺口**：非结构化、错误日志无 rid、静态路径不记、`/api/health` 噪音、无指标 |
| 健康 | `GET /api/health` 固定字段；不探 DB | `app.mjs` `healthPayload()` | **缺口**：DB 损坏时仍 `ok:true`，Docker HEALTHCHECK 失真 |

### 2.2 用户主流程

```mermaid
flowchart TD
    E[入馆 enter<br/>首次：新手教程 3 步] --> P[看一眼 pre<br/>紧 / 累 / 乱 三滑杆]
    P --> M[心境 mood<br/>沉 / 平 / 明 + 昨夜睡眠]
    M --> S[墨境 scene<br/>6 选 1，推荐「合此刻」]
    S --> L[听一句 line]
    L --> I[落墨 ink<br/>自由笔 / 11 块墨块]
    I --> PO[再看一眼 post]
    PO --> R[收卷 reveal<br/>画卷 + 朱砂印]
    R -->|存进馆藏 / 带走| G[馆藏 gallery<br/>本机 或 云端]
    R -->|看这一程| JR[墨迹报告 journey]
    R -->|做一次心迹筛查| SC
    SC[心迹 screening<br/>PHQ-9 ×9 → GAD-7 ×7 → 睡眠 → 备注] --> RP[心迹报告<br/>分数 / 区间 / 建议 / 安全提醒]
    RP -->|打印 / 存 PDF / 导出 JSON| RP
    RP -->|保存到云端（勾选同意）| H[记录 history<br/>列表 + 趋势]
    H --> ST[设置 settings<br/>声音 / 教程 / 我的本机与云端数据]
    AG[墨侍 agent<br/>脚本模式，只留本机] -.随时可开.-> E
    AG -.危机关键词.-> CRS[固定安全卡片<br/>12356 / 120 / 110]
    RP -.safety.flag.-> CRS
```

数据流（与流程对应）：默认全部落 `localStorage`（`session.v1` / `reports.v1` / `gallery.v1` / `agent.v1`）；只有「存进馆藏 / 保存到云端」且勾选同意才调用 `/api/scrolls` 或 `POST /api/reports`（`consent.store=true`）；server 模式由 `GET /api/health` 800ms 探测决定，失败一律本机模式。

---

## 3. 缺失项清单（逐条对照 `PRODUCTION_READINESS.md`）

归类说明：**工程可做** = 纳入 §4 需求池；**运营方待办** = 归入 §7 上线检查清单，不写进需求池。编号 `G-P0-n` 对应该文档 §2 的条目；`N-n` 为本次源码核查新发现。

### 3.1 P0（没有这些不能公开运营）

| 编号 | 缺口描述 | 归类 | 本期 | 理由 / 拆分 |
|---|---|---|---|---|
| G-P0-1a | 域名、ICP 备案、公安备案、医疗健康内容前置审批评估 | 运营方待办 | — | 需运营主体与云账号；工程无法替代 |
| G-P0-1b | 隐私政策 / 用户协议填入真实主体、联系人、地址并法务定稿 | 运营方待办（底稿已有） | 产品侧补「联系入口」UI（R-10） | `docs/PRIVACY.md` 的 `【待填】` 必须由运营方填 |
| G-P0-2 | 医疗器械 / 临床边界：不得宣称诊断；医院合作、伦理、效度研究均无 | 运营方待办 + 研发红线 | 文案继续由 `lint-copy` 门禁守住 | 本期不触碰量表、阈值、报告结论模板；不新增任何「评估/改善」字样 |
| G-P0-3a | 用户数据权利：无「导出全部」入口；删除云端仅设置/历史页局部入口，**失败静默**（`settings.js` L424 `() => {}`）；Pages 静态模式无云端 | 工程可做 | **纳入** R-06 | PIPL 查阅/复制/删除权；`docs/PRIVACY.md` §6 已承诺 |
| G-P0-3b | 无管理后台：客服/审计/删除工单；审计只写不读（`store.listAudit` 无端点）；安全事件只有计数 | 工程可做（API 本期；UI 为 P1） | **纳入** R-04 / R-05（P0），R-09（P1） | 内测 1–2 名运营者用 API 即可；审计可查是隐私政策承诺的底线；工单体系本期不做 |
| G-P0-3c | 无登录 / 找回 / 多设备同步 | 工程可做但与「不引入 PII」前提冲突 | **不纳入**（见 R-21 评估，P2） | 恢复码类方案本质是「凭据即身份」，需独立设计；内测期在关于页说明「换设备重新开始」 |
| G-P0-3d | 邮箱/手机号/Passkey 账号（PRODUCTION_READINESS P1 建议） | 工程可做 | **不纳入** | 主理人前提 3：不引入 PII |
| G-P0-4 | 危机干预运营：值守 SOP、升级路径、医院/热线合作、事件记录与复盘 | 运营方待办（真人兜底） + 工程侧提供「安全事件可查」（R-05） | 部分 | 软件内 SOP 已有且验收通过；复盘需要事件列表 → 本期补只读查询 API |
| G-P0-5a | 无第三方渗透测试 / 等保测评 | 运营方待办 | — | 需机构与预算 |
| G-P0-5b | 管理鉴权：无失败限流（受通用读桶 120/min）、失败不审计、单一令牌无分级；`CLIENT_HASH_PEPPER` 用开发值时**没有任何警告或拦截**（`config.clientHashPepperIsDev` 计算后未被使用；`API.md` 声称「缺省启动会警告」与实现不符） | 工程可做 | **纳入** R-01、R-04 | 公网暴破面虽因 32B 随机令牌而低，但加固成本低；配置错误是真实事故源 |
| G-P0-5c | 限流单实例内存级、无 WAF/DDoS 防护、密钥仅环境变量 | 架构现状 / 运营方待办 | — | 单实例是本期定位；WAF 由云侧提供 |
| G-P0-6a | 无监控告警、日志聚合；日志非结构化、错误无 requestId、静态路径不记 | 工程可做 | **纳入** R-02（P0）、R-03（P0）、R-12（P1） | 告警接入（UptimeRobot 等）是运营方待办，但前提是 `/api/health` 真能反映 DB 状态 |
| G-P0-6b | 无定时备份单元与恢复演练；无容量/压测报告、灰度/回滚流程、值班表 | 工程可做（timer、演练脚本、发布手册）/ 运营方待办（压测报告、值班） | **纳入** R-08（P0）、R-18（P1） | 备份脚本与 `--dry-run` 已有，缺「一键安装的定时」与「证明能恢复」 |
| G-P0-7 | 生成式 AI 合规 | 运营方待办（若启用）/ 本期不做 | — | 主理人前提 6：LLM 公网不启用；`AGENT_MODE=scripted` 保持默认 |
| G-P0-8a | 多端上架、商店隐私清单 | 本期不做 | — | 主理人前提 6 |
| G-P0-8b | PWA 无 Service Worker 离线；真机/多浏览器矩阵未做 | 工程可做（评估） | **不纳入本期**（R-20 评估，P2）；浏览器矩阵列入 §7 QA 待办 | 见 §4 R-20 风险说明 |
| G-P0-9 | 性能预算未仪器化；并发/弱网/长会话未测；CDN/缓存策略未线上验证；**静态资源无 ETag/Last-Modified，nginx 对 js/css 覆盖为 1h 缓存且与后端 `Cache-Control` 双头并存，升级后存在新旧模块混载风险** | 工程可做 | **纳入** R-14（P1）；性能仪器化 P2 | 内测规模下缓存一致性比首帧 50ms 更要紧；预算仪器化列入 §7 QA 待办 |
| G-P0-10 | 无埋点/漏斗、无客服/反馈通道、无内容更新流程、版权素材定期复核、展示侧内容安全巡检 | 混合 | **纳入** R-10（P0，反馈/联系入口）；R-19（P1，出处文案一致） | 埋点涉及隐私合规，本期不做（R-23 评估）；内容更新流程与版权复核列入 §7 |
| N-1 | `.github/workflows/` 目录不存在，CI 源文件滞留 `deploy/github-actions-ci.yml`；CI 未构建 Docker 镜像（QA 报告 §10 亦标注 Docker build 未测） | 工程可做 | **纳入** R-07（P0） | 质量门必须真的在仓库里跑 |
| N-2 | `/api/health` 不探 DB；Docker HEALTHCHECK 与 nginx 监控依赖它 | 工程可做 | **纳入** R-03（P0） | DB 损坏时容器仍 healthy |
| N-3 | 关于页出处写「环境声为程序化合成」，但「高山流水」已是真实录音（CC BY 2.5，见 README / CREDITS.md / QA §13.2） | 工程可做（文案） | **纳入** R-19（P1） | 署名不一致是许可合规问题，改动极小 |
| N-4 | 后端时间参数无范围约束：`generatedAt` 可任意过去/未来（绕过留存策略或污染趋势）、`purge.before` 可为未来、`since>until` 不报错 | 工程可做 | **纳入** R-16（P1） | 低成本收紧数据校验 |
| N-5 | 前端无全局异常兜底与可上报的诊断信息；`api.js` 不带 `X-Request-Id`，用户报障无法与服务端日志关联 | 工程可做 | **纳入** R-15（P1） | 异常处理与交互细节 |
| N-6 | 无代码规模门禁：`journey.js` 单闭包 1450 行、`engine.js` 1492 行，后续改动只会更长 | 工程可做 | **纳入** R-17（P1，门禁）；拆分本身**不建议本期做**（见 §4 R-22 评估） | 用门禁防增长，拆分留给 v2.2 |

### 3.2 P1（小范围公开前应完成）

| 编号 | 缺口描述 | 归类 | 本期 | 理由 |
|---|---|---|---|---|
| G-P1-1 | 账号体系（邮箱/手机/Passkey）+ 管理后台 | 同 G-P0-3b/3d | 后台 P0/P1；账号不做 | 同上 |
| G-P1-2 | Postgres / 对象存储 / Redis 限流多实例；迁移回滚演练 | 本期不做（主理人前提） | — | 单实例 SQLite 是内测定位；回滚演练并入 R-08 |
| G-P1-3 | 监控（uptime/错误率/延迟/DB）、告警、日志脱敏审计；备份自动化 + 季度恢复演练 | 工程可做（R-02/03/08/12/13）+ 运营方待办（告警接收） | 纳入 | — |
| G-P1-4 | CI/CD 两环境、GitHub Actions 归位 | 工程可做（R-07）；staging 环境与 token scope 为运营方待办 | 纳入 | — |
| G-P1-5 | 安全加固：WAF、HSTS（nginx 已有）、CSP report-only 观察、依赖/镜像扫描、渗透测试 | nginx HSTS 已实现；CSP report-uri 纳入 R-14（可选 `REPORT_URI`）；其余运营方待办 | 部分 | 零 npm 依赖，依赖扫描不适用；镜像扫描列入 §7 |
| G-P1-6 | 法务文档定稿：隐私政策、用户协议、未成年人条款、研究单独同意、跨境/第三方清单 | 运营方待办；工程侧在 UI 提供入口（R-10） | 待办 | — |
| G-P1-7 | 医院合作材料 | 运营方待办 | — | 不在本期范围 |

### 3.3 P2（规模化 / 商业化）

临床效度研究、常模本地化、多语言、支付/会员、B 端、SLA、商店上架、客服体系、A/B —— **全部本期不做**。PWA 离线（R-20）、恢复码（R-21）、本机匿名统计（R-23）作为工程评估项列在 §4 P2，默认不纳入。

---

## 4. 需求池（本期纳入的工程项）

通用约束（适用于每一条）：
- 零 npm 依赖、无构建步骤、不新增外链；前端文案全部进 `content/`，过 `lint-copy`（无 AI 套话 / 无医疗承诺 / 无 emoji）。
- v1 `/api/scrolls*` 行为与响应不变；现有 273 项测试不改断言；新增测试随需求提交。
- 不触碰 `content/instruments.js`、`js/assessment/*`、`content/safety.js` 的 crisisKeywords；不改变任何报告字段与快照。
- 所有新增 API 错误体保持 `{error:{code,message}}`，不带堆栈；所有响应带 `X-Request-Id`。

### 4.0 优先级总览

| 优先级 | 编号 | 标题 | 涉及模块 |
|---|---|---|---|
| **P0** | R-01 | 生产配置自检与 fail-fast | 后端 / 部署 |
| **P0** | R-02 | 结构化 JSON 日志 + requestId 贯穿 + 错误日志 | 后端 |
| **P0** | R-03 | `/api/health` 细化（DB 探测、503） | 后端 / 部署 |
| **P0** | R-04 | 管理鉴权加固与角色分级 | 后端 |
| **P0** | R-05 | 管理端只读查询：安全事件 / 审计 / 报告摘要 | 后端 |
| **P0** | R-06 | 用户数据权利自助：导出全部 / 删除云端（含反馈） | 前端 / 后端 |
| **P0** | R-07 | CI 工作流归位 `.github/workflows/` + Docker 构建 + 规模门禁 | 部署 / 脚本 |
| **P0** | R-08 | 备份自动化（timer / cron）+ 恢复演练脚本 | 部署 / 脚本 |
| **P0** | R-10 | 反馈与联系入口 | 前端 / 文档 |
| P1 | R-09 | 管理后台最小 Web UI | 前端 |
| P1 | R-11 | `/api/metrics`（JSON） | 后端 |
| P1 | R-12 | 日志轮转：logrotate + journald 建议 | 部署 |
| P1 | R-13 | 容器 / systemd 加固补齐 | 部署 |
| P1 | R-14 | 静态资源缓存一致性（ETag/304）与头统一 | 后端 / 部署 |
| P1 | R-15 | 前端异常兜底、请求 ID 与错误文案映射 | 前端 |
| P1 | R-16 | 后端时间与查询参数校验收紧；同意书版本核对 | 后端 |
| P1 | R-17 | 代码规模门禁（`check-size`） | 脚本 |
| P1 | R-18 | 发布手册与文档同步（RELEASE / DEPLOY / API / PRIVACY / SECURITY） | 文档 |
| P1 | R-19 | 关于页出处文案与 CREDITS 一致 | 前端 / 文档 |
| P2 | R-20 | Service Worker 离线（评估：不纳入） | 前端 |
| P2 | R-21 | 不收 PII 的恢复码 / 配对码（评估：不纳入） | 前端 / 后端 |
| P2 | R-22 | 大文件拆分 journey.js（评估：不纳入） | 前端 |
| P2 | R-23 | 本机匿名使用统计（opt-in） | 前端 |

> 编号在本文内唯一；上表「总览」顺序按优先级，详细条目按编号顺序展开。

---

### R-01 生产配置自检与 fail-fast（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 运维者，I want 服务在配置错误时拒绝启动或大声警告，so that 不会带着开发密钥 / 关闭限流的状态上线。 |
| 现状 | `config.clientHashPepperIsDev` 已计算但无人使用；`index.mjs` 对 dev pepper、`RATE_LIMIT=off` 均无提示；`API.md`/`.env.example` 声称「日志警告」与实现不符。 |
| 规则 | 新增 `config.mjs → assertProductionConfig(config)`，在 `createApp()` 打开 DB **之前**执行（避免半初始化）。`NODE_ENV=production` 时：**(a)** `clientHashPepperIsDev` → 退出码 1，错误列出 `CLIENT_HASH_PEPPER` 未配置；**(b)** `rateLimitEnabled=false` → 退出码 1；**(c)** `ADMIN_TOKEN` 已设置但长度 < 32 → 退出码 1；**(d)** `ADMIN_TOKEN` 与 `ADMIN_VIEWER_TOKEN` 相同 → 退出码 1；**(e)** `ADMIN_TOKEN` 为空 → **警告**（管理端 404 是安全默认，不阻断）；**(f)** `HOST=0.0.0.0` 且 `TRUST_PROXY=0` → 警告「限流将按直连 IP 聚合」。非 production：(a)(b) 降级为警告（保持本地测试可 `RATE_LIMIT=off`）。启动横幅新增一行 `配置     production|development · 警告 N 条`。 |
| 验收标准 | Given `NODE_ENV=production` 且未设 `CLIENT_HASH_PEPPER`，When `node server/index.mjs`，Then 进程退出码 1、stderr 含 `CLIENT_HASH_PEPPER`、未创建 `museum.db`。<br>Given production + `RATE_LIMIT=off`，When 启动，Then 退出码 1 且提示 `RATE_LIMIT`。<br>Given production + 合法 pepper + 限流开 + 空 `ADMIN_TOKEN`，When 启动，Then 正常监听且 stdout 含「管理端未启用」警告。<br>Given 无 `NODE_ENV` + dev pepper，When 启动，Then 正常监听且 stdout 含「开发盐」警告。<br>现有 `server/tests/config.test.mjs`、`entry.test.mjs` 不改断言全部通过；新增 ≥ 6 项。 |
| 涉及模块 | `server/config.mjs`、`server/index.mjs`、`deploy/Dockerfile`（已 `NODE_ENV=production`，需确保 compose 不注入空 token 导致误判）、`.env.example`、`docs/DEPLOY.md` |
| 假设 | Docker 镜像固定 `NODE_ENV=production`，因此 compose 启动必须提供 pepper；compose 注释与 DEPLOY 同步说明。 |

### R-02 结构化 JSON 日志 + requestId 贯穿 + 错误日志（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 运维者，I want 每条日志是一行 JSON 且带 `rid`，so that 能用 `jq`/日志平台按请求 ID 串起访问、限流、错误与管理操作。 |
| 现状 | 访问日志仅 `/api/*`（`app.mjs` L361–366）；错误 `sendUnknownError` 打印整段栈且无 rid；`routes-v2.mjs` 收到 `logger` 但 `void logger`；`/api/health` 每 30s 被 HEALTHCHECK 打一次访问日志。 |
| 规则 | 新增 `server/logger.mjs`：`createLogger({ format, level, out })`，`format` 由 `LOG_FORMAT=json|text` 决定，缺省 `NODE_ENV=production ? 'json' : 'text'`；`LOG_LEVEL=debug|info|warn|error`（默认 info）。事件固定字段：`ts`（ISO）、`level`、`event`、`msg`、`rid`、以及事件专属字段。事件表：`server.start` / `server.stop` / `db.migrate` / `http.access`（method, path（不含 query）, status, ms, rid, bucket?）/ `http.error`（status, code, rid, stack）/ `ratelimit.blocked`（bucket, rid）/ `admin.auth_failed`（rid, ipHashPrefix）/ `admin.action`（action, rid）/ `safety.event`（source, reasons）/ `config.warn`。**访问日志覆盖全部路径**（含静态），`/api/health` 在 info 级不记（debug 才记）。**绝不**记录：body、clientId 原文、note、对话、令牌、IP 原文、query string。**约束**：启动第一行 `[ink-museum] listening on <url> mode=<mode>` 必须保持纯文本（`server/tests/entry.test.mjs` L36/L61 依赖），横幅之后才切换到 JSON。`routes-v2.mjs`、`agent-bridge.mjs`、`store.mjs` 统一使用注入的 logger，不再直接 `console.*`。 |
| 验收标准 | Given `LOG_FORMAT=json`，When 发起一次 `GET /api/reports`（无 X-Client-Id → 400），Then stdout 新增两行可 `JSON.parse` 的记录：`http.access{status:400, rid:X}` 与 `http.error{status:400, code:'invalid_client_id', rid:X}`，两行 `rid` 相同，且不含请求体。<br>Given 触发限流 429，Then 有 `ratelimit.blocked{bucket:'read', rid}`。<br>Given 制造一个非 HttpError 异常，Then 500 响应体无堆栈，日志 `http.error{status:500, stack}` 含堆栈与 rid。<br>Given `LOG_FORMAT=text`，Then 行形如 `[ink-museum] GET /api/reports 400 3ms rid=X`，并保留首行 `listening on`。<br>Given 连续 10 次 `GET /api/health`，Then info 级无对应 `http.access`。<br>现有 `v2-security.test.mjs` 日志脱敏断言全部保留并通过；新增 ≥ 8 项。 |
| 涉及模块 | `server/logger.mjs`（新）、`app.mjs`、`http-util.mjs`、`routes-v2.mjs`、`agent-bridge.mjs`、`store.mjs`、`db.mjs`、`index.mjs`、`docs/SECURITY.md` §6（日志字段清单）、`docs/API.md` §3 |
| 假设 | Docker json-file 驱动按行收集，JSON 一行一条可直接被 Loki/CloudWall 等解析；不引入日志库。 |

### R-03 `/api/health` 细化（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 监控系统，I want 健康检查能反映数据库是否可用，so that DB 损坏时容器变 unhealthy、探针告警。 |
| 现状 | `healthPayload()` 永远 `ok:true`。 |
| 规则 | `GET /api/health`（浅检，Docker/nginx 用）：执行 `SELECT 1 FROM schema_meta LIMIT 1`（超时 2s）。成功 → 现有字段**原样保留**（`ok/version/mode/serverVersion/contentVersion/db/features/time`）并新增 `uptimeSec`；失败 → HTTP **503**，`{ok:false, version, serverVersion, time, checks:{db:'fail'}, error:{code:'db_unavailable', message:'数据库暂不可用'}}`。`GET /api/health?deep=1`（深检，人工/发布后）：在浅检基础上加 `checks.disk`（`DATA_DIR` 可写：写删 1 字节临时文件）、`db:{sizeBytes, walBytes, reports, scrolls, safetyEvents}`、`memory:{rssBytes, heapUsedBytes}`、`config:{rateLimit, trustProxy, adminEnabled, logFormat}`（不含任何密钥）。浅检继续豁免限流与访问日志（R-02）。`features` 新增 `adminRoles:['admin','viewer']` 中已配置者，`metrics:true|false`（R-11 落地后）。 |
| 验收标准 | Given 正常运行，When `GET /api/health`，Then 200，原有 7 个字段与值不变（`server/tests/api.test.mjs` 现有断言通过），多出 `uptimeSec` 与 `checks.db='ok'`。<br>Given 在只读副本上把 `museum.db` 改名（或 `DATA_DIR` 不可写 + 关闭 DB 句柄的测试桩），When `GET /api/health`，Then 503 且 `ok:false`。<br>Given `?deep=1`，Then 含 `db.reports` 数字与 `config.rateLimit`，且响应文本不包含 `ADMIN`、`PEPPER`、`LLM_API` 任一子串。<br>Docker `HEALTHCHECK`（浅检）在 `docker compose up` 后 60s 内 `healthy`。新增 ≥ 4 项。 |
| 涉及模块 | `server/app.mjs`、`server/store.mjs`（新增 `ping()`、`dbStats()`）、`docs/API.md` §5.1、`docs/DEPLOY.md` §7 |
| 假设 | 不做 `PRAGMA integrity_check`（全表扫描，数据量大时慢）；完整性由备份 manifest（`scripts/backup.mjs` 已做）与恢复演练（R-08）保证。 |

### R-04 管理鉴权加固与角色分级（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 运营负责人，I want 只读同事能看统计与审计但不能导出/清理，且暴力尝试会被限流并留痕，so that 令牌泄漏面最小、事后可查。 |
| 现状 | 单一 `ADMIN_TOKEN`；`safeEqual`（sha256 + `timingSafeEqual`）已实现；失败走通用读桶 120/min；失败不审计。 |
| 规则 | **(1) 角色分级**：新增 `ADMIN_VIEWER_TOKEN`（只读）。`requireAdmin(req, role)`：`role='viewer'` 接受 admin 或 viewer 令牌；`role='admin'` 只接受 `ADMIN_TOKEN`。未配置任何令牌 → 管理端全部 404（不变）；只配置 viewer → 导出/清理 404。**权限矩阵**：`stats / safety-events / audit / reports 列表 / metrics` = viewer；`export / purge / （未来）删除单条` = admin。`X-Admin-Role: admin|viewer` 响应头回显当前角色。**(2) 失败限流**：新桶 `adminAuth`（`ADMIN_AUTH_LIMIT_MAX=10`、`ADMIN_AUTH_LIMIT_WINDOW_MS=900000`，按 IP）；每次 401 计 1 次；桶满后对该 IP 的管理端请求直接 429 `rate_limited`（在比较令牌之前），`Retry-After`。成功不计。**(3) 失败审计**：仅在 `ADMIN_TOKEN` 已配置时，每次 401 写 `admin_audit{action:'admin_auth_failed', target:null, ip_hash}`（不存令牌、不存 IP 原文）。**(4)** `features.admin` 语义不变（任一令牌已配置即 true）。 |
| 验收标准 | Given 仅配置 `ADMIN_VIEWER_TOKEN`，When `GET /api/admin/stats` 带 viewer 令牌，Then 200 且 `X-Admin-Role: viewer`；When `GET /api/admin/export?format=csv` 带同一令牌，Then 404 `not_found`。<br>Given 配置两个令牌，When `POST /api/admin/purge?before=...` 带 viewer 令牌，Then 401 `unauthorized`；带 admin 令牌，Then 200。<br>Given 配置 `ADMIN_TOKEN`，When 同一 IP 连续 10 次错误令牌，Then 第 11 次 429 且 `Retry-After ≥ 1`；`listAudit()` 中有 10 条 `admin_auth_failed`，无令牌明文。<br>Given 未配置令牌，When 任意 `/api/admin/*`，Then 404 且不写审计、不计失败桶。<br>现有 `v2-export-admin.test.mjs` 16 项不改断言通过；新增 ≥ 8 项。 |
| 涉及模块 | `server/config.mjs`（新 env）、`server/ratelimit.mjs`（复用）、`server/routes-v2.mjs`、`server/store.mjs`（审计 action 枚举文档化）、`.env.example`、`docs/API.md` §8、`docs/SECURITY.md` §4/§10 |
| 假设 | 两级足够内测期使用；不做用户表、不做 MFA（反代层可加 Basic Auth 双保险，写入 DEPLOY）。 |

### R-05 管理端只读查询：安全事件 / 审计 / 报告摘要（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 运营者，I want 在浏览器/curl 里看到去标识的安全事件时间线、管理审计与报告摘要，so that 能做危机事件周度复盘、核对留存策略、响应删除请求核验。 |
| 现状 | `safety_events` 只有计数（`adminStats.safetyEvents`）；`store.listAudit(limit)` 有 SQL 无端点；无报告列表（仅研究导出与单条导出）。 |
| 规则 | 新增 3 个 GET（均 viewer 可用，走读桶）：**(a)** `GET /api/admin/safety-events?since=&until=&source=report|agent&limit=50&cursor=` → `{items:[{id, createdAt, source, reasons:[枚举], reportId|null}], total, nextCursor}`；**不含** `client_hash`、不含原文。**(b)** `GET /api/admin/audit?limit=50&cursor=&action=` → `{items:[{id, createdAt, action, target, ipHashPrefix(8 hex)}], total, nextCursor}`。**(c)** `GET /api/admin/reports?since=&until=&kind=&safety=0|1&limit=50&cursor=` → `{items:[{id, kind, generatedAt, phq9, gad7, band, safety, adviceTier, consentStore, consentResearch}], total, nextCursor}`（字段 = `reportSummary` + 同意标记；**不含** `note`、`client_hash`、`report_json`）。`limit` 上限 200；`since/until` ISO（`invalid_time` 400）；`since>until` → 400 `invalid_time`（R-16 同步）。统一在 `store.mjs` 新增 `listSafetyEvents / listReportsAdmin` 参数化 SQL。 |
| 验收标准 | Given 两份报告（一份 `safety.flag=true`）与一次墨侍危机会话，When `GET /api/admin/safety-events`，Then 2 条、`source` 分别为 `report`/`agent`、`reasons` 为枚举数组，响应文本不含 `client_hash` 列值与备注。<br>Given 执行一次 purge 后 `GET /api/admin/audit`，Then 最新一条 `action='admin_purge'`、`target` 含 `before=`、`ipHashPrefix` 长度 8。<br>Given `GET /api/admin/reports?safety=1`，Then 仅返回带安全标记的报告摘要，不含 `note` 字段。<br>Given `limit=500`，Then 截断为 200；`limit=abc` → 400 `invalid_limit`。<br>新增 ≥ 10 项。 |
| 涉及模块 | `server/store.mjs`、`server/routes-v2.mjs`、`docs/API.md` §8、`docs/PRIVACY.md` §6（运营者如何核验删除） |
| 假设 | 危机事件复盘属运营流程（SOP 为运营方待办，见 §7）；本需求只提供数据面。 |

### R-06 用户数据权利自助：导出全部 / 删除云端（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 用户，I want 一键导出我在本机与云端的全部数据、并在明确知道后果后删除云端数据且得到结果反馈，so that 我对数据有控制权（PIPL 查阅/复制/删除权）。 |
| 现状 | 报告级 JSON 导出有；无「全部」导出；删除云端按钮（设置页、历史页）双击 3.2s 内确认，失败静默；无云端数量提示。 |
| 规则 | **后端**：(a) `GET /api/clients/me`（`X-Client-Id`）→ `{reports:n, scrolls:m, safetyEvents:k}`（读桶）。(b) `GET /api/clients/me/export?format=json|csv`（`X-Client-Id`；读桶）→ JSON 附件 `ink-museum-my-data-<date>.json`：`{exportedAt, schemaVersion, reports:[{report, meta}], scrolls:[toDetailRecord 字段 + imageUrl], safetyEvents:[{createdAt, reasons}]}`；**不含** `clientId` 原文、`client_hash`、ip；画卷以 URL 引用（不含 base64，附件体积可控）。`format=csv` → 全部报告 `flattenReportForCsv` 行（BOM）。(c) `DELETE /api/clients/me` 行为不变，响应新增 `safetyEvents` 已有。**前端（设置页「我的数据」区，见 §5）**：server 模式下显示「云端：报告 N 份 · 画卷 M 幅」（进入设置时拉取 `/api/clients/me`，失败显示「云端暂不可见」）；按钮「导出本机数据」（本机报告 + 画卷元数据含 dataURL，不含墨侍对话）、「导出云端数据」、「删除云端数据」。「删除云端数据」改为**确认浮层**（不再用按钮二连击）：列出将删除的数量、说明「本机记录不受影响；删除后无法恢复；历史备份中的副本会在备份轮换周期内清除」；按钮「取消」/「确认删除」（朱砂色）。成功 → toast「云端数据已删除。」并刷新计数为 0、历史页云端区同步刷新；失败 → 浮层内行内提示「没删成。请稍后再试，或联系我们（编号 <rid>）。」+「再试一次」。历史页 `historyCloudDelete` 复用同一确认浮层。 |
| 验收标准 | Given client A 有 2 份报告、1 幅画卷，When `GET /api/clients/me/export?format=json`，Then 200 附件含 `reports.length=2`、`scrolls.length=1`，文本不含 A 的 `clientId` 原文；client B 用自己的 `X-Client-Id` 请求 → 200 但 `reports.length=0`（不泄漏存在性）。<br>Given 无 `X-Client-Id`，When 调用 (a)/(b)，Then 400 `invalid_client_id`。<br>Given server 模式 E2E：设置页显示「云端：报告 2 份」→ 点「删除云端数据」→ 浮层显示 2 份/1 幅 → 「确认删除」→ toast「云端数据已删除。」→ 计数变 0 → `/api/admin/stats.reports` 减 2。<br>Given 断网（路由拦截返回 500），When 确认删除，Then 浮层显示失败提示含 rid，「再试一次」按钮可用，不关闭浮层。<br>Given local 模式，When 打开设置，Then 不显示云端区；「导出本机数据」下载 JSON 含全部本机报告。0 console error。新增后端 ≥ 6 项、前端单测 ≥ 4 项、E2E ≥ 6 checks。 |
| 涉及模块 | `server/routes-v2.mjs`、`server/store.mjs`、`js/api.js`、`js/settings.js`、`js/history.js`、`js/main.js`（ctx.getRemoteSummary）、`content/content.js`（`settings.*` 文案）、`docs/API.md`、`docs/PRIVACY.md` §6 |
| 假设 | 导出不含墨侍对话（默认只在本机，用户可在墨侍抽屉查看/清空）；若需要可 P2 增加「包含对话」勾选。 |

### R-07 CI 工作流归位 + Docker 构建 + 规模门禁接入（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 维护者，I want 每次 push/PR 自动跑完整质量门并构建镜像，so that 坏版本到不了 main。 |
| 现状 | `.github/` 不存在；CI 源文件在 `deploy/github-actions-ci.yml`；无 Docker build 步骤；lint-copy 步骤有「文件不存在则跳过」的历史兜底。 |
| 规则 | 新建 `.github/workflows/ci.yml`（内容基于 `deploy/github-actions-ci.yml`）：矩阵 `node-version: ['22','24']`；步骤：`npm test` → `validate-content` → `check-encoding` → `lint-copy`（**去掉跳过兜底**，文件缺失即 FAIL）→ `check-size`（R-17 落地后）→ `build-standalone` → `docker build -f deploy/Dockerfile -t ink-museum:ci .`（仅 ubuntu，Node 24 job）→ 可选 `docker run` 冒烟（起容器、等 healthy、`curl /api/health`）。`deploy/github-actions-ci.yml` 删除，`docs/DEPLOY.md` 改为指向 `.github/workflows/ci.yml`；`package.json` 新增 `"check:size"`、并入 `"check"`。 |
| 验收标准 | Given 仓库根存在 `.github/workflows/ci.yml` 且 YAML 可解析（`node -e` 用零依赖方式做缩进/键检查，或 `docker compose` 无关），When 在 GitHub 推送，Then Actions 出现「CI」运行（需运营方 token，见 §7）。<br>Given 本地运行 `npm run check`，Then 包含 `check-size`。<br>Given `scripts/lint-copy.mjs` 被临时改名，When CI 步骤 lint-copy，Then 失败而非跳过。<br>交付说明中附 `ci.yml` 全文与本地 `act`/手工等价命令输出。 |
| 涉及模块 | `.github/workflows/ci.yml`（新）、`deploy/github-actions-ci.yml`（删）、`package.json`、`docs/DEPLOY.md` |
| 假设 | 推送 `.github/` 需要仓库 token 具备 `workflow` scope —— 运营方待办（§7）；工程侧只负责文件就绪。不配置自动部署（Pages 仍走 `deploy-pages.ps1`）。 |

### R-08 备份自动化（timer / cron）+ 恢复演练脚本（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 运维者，I want 备份每天自动跑、自动轮换，并能一条命令证明「最近一份备份可恢复」，so that 数据丢失时不是第一次恢复。 |
| 现状 | `scripts/backup.mjs`（VACUUM INTO + tar + manifest + `--json`）、`scripts/restore.mjs`（`--dry-run`、`--force`、`--replace-images`）已验收；DEPLOY 仅有 cron 示例；无 timer 单元、无轮换参数、无演练脚本；Docker 命名卷备份需停服或找挂载点。 |
| 规则 | (a) `scripts/backup.mjs` 新增 `--keep-days <n>`（删除 `ink-museum-backup-*.tar` 中 mtime 早于 n 天的文件，并在 `--json` 摘要输出 `pruned`）；非 0 退出码在备份失败时（已是）。(b) 新增 `deploy/mozhu-backup.service`（`Type=oneshot`，`User=mozhu`，`ExecStart=/usr/bin/node /opt/ink-museum/scripts/backup.mjs --data-dir /var/lib/mozhu --out-dir /var/backups/mozhu --keep-days 30 --json`，`ReadWritePaths=/var/backups/mozhu`）与 `deploy/mozhu-backup.timer`（`OnCalendar=*-*-* 03:30:00`，`Persistent=true`，`RandomizedDelaySec=15m`）。(c) 新增 `scripts/backup-drill.mjs`：取 `--out-dir` 最新 tar → `restore.mjs --dry-run` → 恢复到临时目录 → 用 `createApp({dataDir: tmp, port: 0})` 起服务 → `GET /api/health?deep=1` 比对 `db.reports/scrolls` 与 `manifest.json` 行数 → 打印 `DRILL PASS` / 退出码 1；全程不触碰生产 `DATA_DIR`。(d) compose 增加 `backup` profile 服务（` profiles: ["backup"]`，挂载卷与备份目录，执行同一脚本）或在 DEPLOY 明确推荐绑定挂载（二选一，默认文档化绑定挂载）。 |
| 验收标准 | Given 生成 2 份备份并把其中 1 份 mtime 改为 40 天前，When `backup.mjs --keep-days 30 --json`，Then 旧文件被删、摘要 `pruned=1`，新备份存在且 `manifest.integrity='ok'`。<br>Given 一份合法备份，When `node scripts/backup-drill.mjs --out-dir <dir>`，Then 输出 `DRILL PASS`、退出码 0，临时目录被清理，生产 `museum.db` mtime 不变。<br>Given 篡改 tar 内 `museum.db` 一个字节，When 演练，Then 退出码 1 且不启动服务（sha256 校验先失败）。<br>`systemd-analyze verify deploy/mozhu-backup.service deploy/mozhu-backup.timer` 无 error（Linux CI 上跑）。`tests/e2e/v2-deploy-check.mjs` 新增「备份→演练」项。新增 ≥ 4 项。 |
| 涉及模块 | `scripts/backup.mjs`、`scripts/backup-drill.mjs`（新）、`deploy/mozhu-backup.service`、`deploy/mozhu-backup.timer`、`deploy/docker-compose.yml`、`docs/DEPLOY.md` §6、`tests/e2e/v2-deploy-check.mjs` |
| 假设 | 备份目录权限 700、加密与异地保存属运营方待办（§7）；演练脚本不替代「停服恢复」的人工演练（建议上线前做一次，列入 §7）。 |

### R-10 反馈与联系入口（P0）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 用户，I want 在关于页和设置页找到反馈渠道与隐私联系邮箱，so that 遇到问题或要行使数据权利时知道找谁。 |
| 现状 | 关于页有源码链接；无反馈/联系；`PRIVACY.md` 联系方式为 `【待填】`。 |
| 规则 | `content/content.js` 新增 `about.contactTitle`、`about.contactText`（一句：遇到问题或想行使数据权利，可通过以下方式联系；不要在邮件里写量表内容）、`about.feedbackUrl`（默认 GitHub Issues：`https://github.com/kleinblue-dev/ink-museum/issues`）、`about.contactEmail`（可为空；非空才渲染 mailto）、`about.privacyPolicyUrl`（可为空；指向部署方托管的隐私政策，非空才渲染）。关于页在「隐私」段之后新增「联系与反馈」段（链接 `rel="noopener noreferrer"`，与现有「前身」链接同样渲染方式）；设置页「版本」区底部加一行「联系与反馈」按钮 → `#about`。`validate-content.mjs` 新增：`feedbackUrl` 必须是 `https://` 且非空；`contactEmail` 若非空须匹配基础邮箱正则。CSP `connect-src 'self'` 不受影响（`<a href>` 跳转不受限）。 |
| 验收标准 | Given 默认 content，When 打开关于页，Then 存在「联系与反馈」标题与一个 `https://` 链接，0 外链请求（仅 `<a>`，不自动加载）；设置页存在跳转关于页的按钮。<br>Given `contactEmail` 填入合法邮箱，When 打开关于页，Then 渲染 `mailto:` 链接；填入非法字符串 → `validate-content` FAIL。<br>lint-copy PASS（文案不得含「希望对你有所帮助」等套话、不得含 emoji、不得含「准确率」）。E2E 新增 ≥ 3 checks。 |
| 涉及模块 | `content/content.js`、`js/main.js`（关于页）、`js/settings.js`、`scripts/validate-content.mjs`、`docs/PRIVACY.md` §12（提示运营方同步填写） |
| 假设 | 不做站内反馈表单（会收集自由文本，与「不收集 PII」前提冲突，且需内容巡检）；真实邮箱与隐私政策 URL 由运营方决定（§6 Q3）。 |

---

### P1（本期可做，允许延后到内测后第一轮迭代）

#### R-09 管理后台最小 Web UI（P1）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 运营者，I want 一个只读后台页面，so that 不用 curl 就能看概览、安全事件、审计。 |
| 规则 | 新增 `admin.html` + `js/admin/*.js` + `css/admin.css`（**不**进入 standalone 构建；仅 server 模式托管）。登录 = 粘贴令牌 → `sessionStorage['ink-museum.admin.token']`（关闭标签即失效）；请求带 `Authorization: Bearer`。页面：概览（`/api/admin/stats` 卡片）、安全事件（时间线，按天分组，只有枚举原因）、审计（表格）、报告（摘要表 + 跳转导出）、导出/清理（仅 `X-Admin-Role: admin` 时显示；清理需输入日期并二次确认）。文案进 `content/admin.js`（纳入 lint-copy 目标）。无内联脚本/样式（CSP 兼容）。 |
| 验收标准 | `GET /admin` 200（静态）；无令牌访问显示登录框；viewer 令牌看不到导出/清理区；admin 令牌执行 purge 需勾选确认；0 console error；`build-standalone` 产物不含 admin 代码。新增 E2E ≥ 8 checks。 |
| 涉及模块 | 前端、`server/static.mjs`（确认 `/admin.html` 可达且被 CSP 覆盖）、`content/admin.js` |
| 延后风险 | 低；内测期可用 API。 |

#### R-11 `/api/metrics`（JSON，P1）

| 项 | 内容 |
|---|---|
| 规则 | `GET /api/metrics`（viewer 或 admin 令牌；未配置令牌 → 404；豁免限流、访问日志 debug 级）：`{time, uptimeSec, http:{requests, byStatus:{2xx,4xx,5xx}, latencyMs:{p50,p95,max}}, rateLimit:{blockedByBucket}, admin:{authFailed}, safety:{eventsTotal}, db: R-03 深检字段, memory}`。进程内滑动窗口（最近 10 分钟，环形 1024 条），零依赖。Prometheus 文本格式不做（P2）。 |
| 验收标准 | 无令牌 404/401；有令牌 200 且字段齐全；连续 100 次请求后 `p95` 为数字；不含 IP/路径。新增 ≥ 4 项。 |

#### R-12 日志轮转：logrotate + journald（P1）

| 项 | 内容 |
|---|---|
| 规则 | 新增 `deploy/logrotate/mozhu.conf`（`/var/log/mozhu/*.log`，`daily`、`rotate 14`、`compress`、`missingok`、`notifempty`、`copytruncate`；用于非 journald 的手工部署或 `LOG_FILE` 场景——若不实现 `LOG_FILE`，则改为提供 `deploy/journald-mozhu.conf`（`[Journal] SystemMaxUse=200M MaxRetentionSec=30day`）并在 DEPLOY 说明 `mkdir /etc/systemd/journald@mozhu.service.d/`）。Docker 已有 json-file 10m×3（保持）。 |
| 验收标准 | `logrotate -d deploy/logrotate/mozhu.conf` 无 error；DEPLOY §7 写明三种部署方式各自的轮换与保留。 |

#### R-13 容器 / systemd 加固补齐（P1）

| 项 | 内容 |
|---|---|
| 现状 | 已有：非 root（uid 1000）、HEALTHCHECK、`no-new-privileges`、STOPSIGNAL、systemd `ProtectSystem=strict` 等。 |
| 规则 | compose 增加 `init: true`、`read_only: true`（根文件系统只读；`tmpfs: - /tmp`）、`cap_drop: ["ALL"]`、`logging.options.max-file` 保持；Dockerfile 固定 `node:24-slim` 的 minor（如 `24.14-slim`）并在 DEPLOY 说明升级流程；systemd 增加 `MemoryMax=`、`TasksMax=` 建议值（注释形式）。 |
| 验收标准 | `docker compose up` 后 60s 内 healthy；`docker compose exec mozhu touch /app/x` 失败（只读）；`docker compose exec mozhu sh -c 'echo > /data/.probe && rm /data/.probe'` 成功；R-01 在容器内 production 模式下按预期 fail-fast/警告。新增部署冒烟 ≥ 4 checks。 |

#### R-14 静态资源缓存一致性与响应头统一（P1）

| 项 | 内容 |
|---|---|
| 现状 | `static.mjs` 对 js/css 发 `max-age=3600`，无 `ETag`/`Last-Modified`；nginx 又 `add_header Cache-Control "public, max-age=3600"`（与后端头并存，双 `Cache-Control`）；文件名无指纹 → 发布后 1 小时内新旧模块混载风险（ES Module 多文件）。 |
| 规则 | `static.mjs`：所有静态响应加 `Last-Modified` 与弱 `ETag: W/"<size>-<mtime>"`，命中 `If-None-Match`/`If-Modified-Since` → 304；`Cache-Control`：HTML `no-cache`（不变），`js/css/mjs` → `public, max-age=0, must-revalidate`，图片/音频/`webmanifest`/`masks.json` → `public, max-age=86400`。nginx：静态 location **不再**下发 `Cache-Control`/`expires`（统一由后端，与 CSP 同一原则），保留 gzip 与 `gzip_vary on`。可选 `REPORT_URI` 环境变量：非空时 CSP 追加 `report-uri`（report-only 观察期，不启用 `report-to`）。 |
| 验收标准 | Given `GET /js/main.js` 200 带 ETag，When 再带 `If-None-Match` 请求，Then 304 且无 body；响应头只有一个 `Cache-Control`（通过 nginx 时用 `curl -sI` 验证）；`/` 为 `no-cache`。`tests/unit`/`server/tests/static.test.mjs` 新增 ≥ 5 项；DEPLOY §5 更新。 |

#### R-15 前端异常兜底、请求 ID 与错误文案映射（P1）

| 项 | 内容 |
|---|---|
| 用户故事 | As a 用户，I want 出错时得到一句能看懂的提示和可提供给客服的编号，so that 不面对白屏或无声失败。 |
| 规则 | (a) `js/api.js`：每个请求生成 `X-Request-Id`（`im-` + 8 位 hex + 时间戳 base36，满足服务端 `[A-Za-z0-9._:-]{8,128}`），并把响应头 `X-Request-Id` 回传给调用方；新增 `mapHttpError(status, data, rid)` → 文案键：429「操作太快了，稍等几秒再试」/ 413「画卷太大，换一张试试」/ 网络「没连上服务器，已存在本机」/ 5xx「服务器出了点问题，请稍后再试（编号 rid）」；文案进 `content/content.js` `errors.*`。(b) 新增 `js/diag.js`：监听 `window.error` 与 `unhandledrejection`，环形缓冲最近 20 条到 `localStorage['ink-museum.diag.v1']`（字段：时间、message 前 200 字、当前 step、版本、rid、UA 简写；**不**含用户内容）；设置页「版本」区新增「复制诊断信息」按钮（复制 JSON 文本）。全局兜底 toast 文案：「出了点问题。这一步可以重来。」(c) `saveFailed` 场景（报告/画卷保存失败）现有 toast 保持，并附 rid。 |
| 验收标准 | `tests/unit/web-api.test.mjs` 新增：请求头含合法 `X-Request-Id`；`mapHttpError(429)` 返回对应文案且含 `Retry-After` 秒数；`web-diag.test.mjs` 新增：缓冲上限 20、不含 `note`/`messages` 字段。E2E：模拟 `/api/reports` 返回 500 → toast 含「编号」；0 console error（兜底不调用 `console.error`）。 |

#### R-16 后端时间与查询参数校验收紧；同意书版本核对（P1）

| 项 | 内容 |
|---|---|
| 规则 | (a) `POST /api/reports` 的 `generatedAt`（若提供）必须满足 `now - 400d ≤ generatedAt ≤ now + 5min`，否则 400 `invalid_time`（防止绕过 `RETENTION_DAYS`、污染趋势）。(b) `POST /api/admin/purge?before=` 必须 `before ≤ now`，否则 400 `invalid_time`。(c) 所有 `since/until` 区间：`since < until` 否则 400 `invalid_time`。(d) `consent.version` 可选字段：提供时必须等于 `CONSENT_VERSION`，否则 400 `invalid_consent`（前端 `saveReportRemote` 始终带 `consent.version`，来自 `/api/health` 或 `CONTENT.consentVersion`）；不提供时保持现有行为（兼容现有测试与 v2.0 前端）。(e) `DELETE /api/clients/me` 幂等：无数据时仍 200 且 `{deleted:{reports:0,scrolls:0,safetyEvents:0}}`（确认现有行为并加测试）。 |
| 验收标准 | 对应 400 矩阵各 ≥ 1 项；(e) 1 项；现有测试不改断言通过。 |

#### R-17 代码规模门禁 `scripts/check-size.mjs`（P1）

| 项 | 内容 |
|---|---|
| 规则 | 零依赖脚本：读取阈值表（行数，按 `wc -l` 口径）：`js/journey.js 1800`、`js/ink/engine.js 1600`、`server/app.mjs 700`、`server/routes-v2.mjs 700`、`server/store.mjs 700`、其他 `js/*.js`/`server/*.mjs` 800、新增文件（不在基线表内）600、单个 `content/*.js` 1200。超过 → FAIL 并打印差值；等于或低于 → PASS。接入 `npm run check` 与 CI。 |
| 验收标准 | 当前基线 PASS（journey 1733 ≤ 1800）；临时追加 100 行到 journey.js → FAIL；`npm run check` 包含该步。 |
| 说明 | 这是 R-22「不拆 journey.js」决策的护栏：允许本期因新功能小幅增长，但不允许再突破。 |

#### R-18 发布手册与文档同步（P1）

| 项 | 内容 |
|---|---|
| 规则 | 新增 `docs/RELEASE.md`：版本号 bump 清单（`package.json`、`SERVER_VERSION`、`Dockerfile` label、compose `image`、`content.about.version`；`contentVersion`/`REPORT_VERSION` 仅在内容/报告结构变化时 bump）、发布步骤（备份 → 构建镜像 → 发布 Pages 静态 → 切换后端 → 冒烟清单 → 观察 24h）、回滚步骤（镜像 tag 回退 + `restore.mjs`）、灰度策略（内测期 = Pages 先、后端后）。同步更新：`DEPLOY.md`（`NODE_ENV`、`LOG_FORMAT/LOG_LEVEL`、`ADMIN_VIEWER_TOKEN`、timer 安装、logrotate/journald、`backup-drill`、健康检查 503 语义）、`API.md`（新端点、错误码、角色矩阵、503）、`SECURITY.md`（§2 T1 更新、§6 日志字段、§10 限制更新）、`PRIVACY.md`（§6 增加「导出全部」操作路径；§12 联系方式提醒）、`README.md`（v2.1 变更摘要、测试数量）。 |
| 验收标准 | 文档中的每个命令在 Linux/Windows 各执行一次通过；`check-encoding` PASS；QA 文档齐全清单从 11 份增至 12 份。 |

#### R-19 关于页出处文案与 CREDITS 一致（P1）

| 项 | 内容 |
|---|---|
| 规则 | `content/content.js` `about.credits` 中「环境声为程序化合成」改为与 `CREDITS.md` 一致：「环境声：古琴《流水》真实录音（CC BY 2.5，墨馆剪辑混音）与程序合成的溪山；亦可选用本机音乐」。保持无 emoji、无套话。 |
| 验收标准 | `lint-copy` PASS；`tests/e2e/copy-audit.mjs` 新增断言：关于页文本包含「CC BY」；`content/audio.js` 的 credit 字段与 about.credits 不矛盾。 |

---

### P2（评估项；默认不纳入本期）

#### R-20 Service Worker 离线（评估：**不建议本期纳入**）

| 维度 | 评估 |
|---|---|
| 价值 | Pages 静态模式（本机模式）下可离线走完 7 步与筛查；对弱网用户有价值。 |
| 成本与风险 | ① 无构建步骤 → 文件名无指纹，SW 预缓存清单只能手写或运行时缓存，版本漂移会导致「页面一半新一半旧」；② 需处理更新提示、`skipWaiting` 策略与 standalone `file://` 冲突；③ CSP `script-src 'self'` 允许 SW，但 `manifest.webmanifest` 的 `start_url`/`scope` 在 Pages 子路径下需验证；④ 缓存中含用户报告？—— 不应缓存 `/api/*`，需明确只缓存静态资源；⑤ 测试矩阵增加「离线」维度，QA 成本高。 |
| 建议 | v2.2 评估，前置条件：静态资源引入内容指纹或 R-14 ETag 稳定后，再做「仅静态资源、network-first for navigation、不缓存 /api」的最小 SW。 |

#### R-21 不收 PII 的恢复码 / 配对码（评估：**不建议本期纳入**）

| 维度 | 评估 |
|---|---|
| 方案 | 本质是把 `clientId`（+ 可选加密密钥）编码为「恢复码」让用户抄写到纸上，在新设备输入。 |
| 风险 | 恢复码 = 凭据；抄写丢失即丢数据、泄漏即被冒用（`SECURITY.md` T2）；需额外的「吊销/重置」流程与文案；内测期用户量小，收益低。 |
| 建议 | 本期在关于页/设置页说明「换设备或清除浏览器数据后，云端记录将无法再关联；可先导出全部数据（R-06）」。v2.2 若做多设备，须先设计吊销与风险告知。 |

#### R-22 大文件拆分 `journey.js`（评估：**不建议本期做拆分；以 R-17 门禁防增长**）

| 维度 | 评估 |
|---|---|
| 现状 | `createJourney()` 单闭包约 1450 行（L286–1733），内部按步骤共享大量闭包状态；`js/ink/engine.js` 1492 行为独立引擎，边界清晰。 |
| 收益 | 可读性、可维护性提升；多人并行改动冲突减少。 |
| 风险 | ① 主流程是产品核心动线，E2E 虽有 122 checks 覆盖，但拆分引入的回归多在「刷新恢复 / 刷新后墨已干 / 托盘与引擎交互」等边角；② standalone 拼接约束（具名导出、无动态 import）限制拆分方式；③ 与 P0 需求（设置页/关于页/诊断）无交集，拆分会拖慢上线。 |
| 建议 | 本期只做 R-17 行数门禁；v2.2 按「步骤拆分（pre/mood/scene/line/ink/post/reveal 各一模块）+ 共享 session 上下文」重构，并以 E2E 全量为发布门。 |

#### R-23 本机匿名使用统计（opt-in）（评估：不纳入本期）

默认关闭、用户主动开启后才在本机累计计数（步骤完成数、筛查完成数），不上报；涉及隐私文案与同意设计，与「无埋点」现状一致，待内测有反馈需求再评估。

---

### 4.9 测试补充总表

| 层 | 现状 | 本期新增（最低） | 说明 |
|---|---|---|---|
| `server/tests` | 112 | ≥ 50（R-01 6、R-02 8、R-03 4、R-04 8、R-05 10、R-06 6、R-11 4、R-14 5、R-16 ≥ 5） | 全部零外网、临时 DATA_DIR、端口 0 |
| `tests/unit` | 161 | ≥ 12（R-06 4、R-15 6、R-19 2） | 纯函数：错误映射、诊断缓冲、导出打包 |
| `tests/e2e` | 235 checks | ≥ 20 checks（设置页导出/删除、关于页联系、admin 页 8、部署门备份演练 4、缓存头 2） | `--suite=v2 --strict` 仍需 0 FAIL |
| 部署门 | 8 | +4（Docker build/run、只读根、timer verify、drill） | `tests/e2e/v2-deploy-check.mjs` |
| 门禁脚本 | 3 | +1（`check-size`） | 并入 `npm run check` 与 CI |

**v2.1 整体验收门**：`npm test` ≥ 335 全绿且 273 项旧测试断言未改；`validate-content` / `check-encoding` / `lint-copy` / `check-size` PASS；`build-standalone` PASS 且不含 admin 代码；E2E `--suite=v2 --strict` 0 FAIL；Docker 镜像在 CI 构建成功且 60s 内 healthy；`backup-drill` PASS；安全红队 46 条与 copy-audit 17 项复跑通过；`PRODUCTION_READINESS.md` 中标注「本期纳入」的缺口在 §7 清单中有对应证据。

---

## 5. UI 交互稿

### 5.1 设置页「我的数据」区（R-06、R-10、R-15）

```
┌─ 设置 ────────────────────────────────────────── 合上 ─┐
│ 声音                                                    │
│   [开/关]  高山流水 | 溪山    音量 ─────●── 42%          │
│   本机音乐：未选择                        [选择本机音频]  │
│ 新手教程                                                │
│   从第一步重新播放，不影响已有记录。      [重看新手教程]  │
│ 我的数据                                                │
│   报告、画卷、对话与本次会话只存在这台设备。              │
│   本机：报告 3 份 · 画卷 2 幅                            │
│   [导出本机数据]   [清空本机记录]                        │
│   ── 云端（已连接）：报告 2 份 · 画卷 1 幅 ──            │
│   保存到云端的只有匿名编号、报告与画卷，不含姓名、手机号。│
│   [导出云端数据]   [删除云端数据]                        │
│   （server 不可达时：云端暂不可见。[再试一次]）          │
│ 版本                                                    │
│   v2.1.0 · 一馆山水，一卷自己。                          │
│   [复制诊断信息]                                         │
│ 隐私                                                    │
│   作答与墨迹默认只留在这台设备。……                      │
│ 联系与反馈                              [关于墨馆]       │
└─────────────────────────────────────────────────────────┘
```

文案要点：
- 「云端（已连接）」括号内三态：已连接 / 暂不可见 / 未连接（local 模式整段不渲染）。
- 「删除云端数据」点击 → 打开 5.2 浮层；不再使用按钮二连击。
- 「复制诊断信息」成功 toast：「诊断信息已复制，可以发给反馈邮箱。」

### 5.2 删除云端数据 · 确认浮层（R-06）

```
┌─ 删除云端数据 ─────────────────────────── 合上 ─┐
│                                                  │
│ 将删除这台设备对应匿名编号下的：                  │
│   报告 2 份 · 画卷 1 幅 · 安全事件 1 条           │
│                                                  │
│ 本机记录不受影响。删除后无法恢复；                │
│ 历史备份中的副本会在备份轮换时清除。              │
│                                                  │
│ （失败态）没删成。请稍后再试，或联系我们           │
│           （编号 7f3a2c9e）。                     │
│                                                  │
│ [取消]                        [再试一次] [确认删除]│
└──────────────────────────────────────────────────┘
```

文案要点：数量为真实拉取值；「安全事件」只报数量，不展示原因；按钮「确认删除」用朱砂色（`--seal`）；Esc / 点遮罩 = 取消。

### 5.3 关于页「联系与反馈」段（R-10、R-19）

```
┌─ 关于 ────────────────────────────────── 合上 ─┐
│ 「墨馆」把一段相处放进宋元画里……                 │
│ 墨馆                                                │
│ 前身：墨间 · 墨心                                   │
│ 源码：github.com/kleinblue-dev/ink-museum          │
│ 隐私：作答、墨迹、报告与对话默认只留在这台设备……     │
│ 联系与反馈                                          │
│   遇到问题，或想查询、导出、删除云端数据，可以通过   │
│   以下方式联系。邮件里请不要写量表内容或个人身份信息。│
│   反馈：<feedbackUrl>                               │
│   邮箱：<contactEmail>（配置了才显示）              │
│   隐私政策：<privacyPolicyUrl>（配置了才显示）      │
│ 出处                                                │
│   背景取自宋元名作（公有领域）……环境声：古琴《流水》 │
│   真实录音（CC BY 2.5，墨馆剪辑混音）与程序合成的   │
│   溪山；亦可选用本机音乐。……                       │
│ [清空本机记录]  [重看新手教程]                       │
└─────────────────────────────────────────────────────┘
```

### 5.4 管理后台（R-09，P1）

```
┌─ 墨馆 · 管理 ──────────────────────────────────────┐
│ [概览] [安全事件] [审计] [报告] [导出与清理*]   角色：只读 │
├──────────────────────────────────────────────────────┤
│ 概览（/api/admin/stats）                              │
│ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐          │
│ │报告 12  │ │画卷 18 │ │安全事件│ │匿名会话│          │
│ │screening 9│ │      │ │  2     │ │  9     │          │
│ └────────┘ └────────┘ └────────┘ └────────┘          │
│ 研究 consent 3 · 生成时间 2026-12-02T03:00Z           │
│ 健康：/api/health?deep=1 → db ok · 2.1MB · wal 0      │
├──────────────────────────────────────────────────────┤
│ 安全事件        来源 [全部 v]  范围 [近 7 天 v]        │
│ 2026-12-02 03:11  agent   reasons: item9              │
│ 2026-12-01 22:40  report  reasons: item9, note_crisis │
├──────────────────────────────────────────────────────┤
│ 审计      2026-12-02 03:30  admin_export  count=0  ip=3f9a1c2b │
│ 导出与清理*（仅 admin）：[导出研究数据 csv] [清理早于 ____ 的报告]│
└──────────────────────────────────────────────────────┘
  * 只读角色不显示；无 client_hash、无备注、无原文。
```

文案要点：页面首行固定「去标识视图：不含匿名编号哈希、备注与对话原文」；「清理」需输入日期并勾选「我知道这不可恢复」。

### 5.5 错误提示（R-15）

| 场景 | 文案（toast，≤ 1 句 + 编号） |
|---|---|
| 保存云端失败（网络） | 没连上服务器，已存在本机。 |
| 保存云端失败（5xx） | 没存上，稍后再试（编号 7f3a2c9e）。 |
| 限流 429 | 操作太快了，稍等 12 秒再试。 |
| 画卷过大 413 | 画卷太大，换一张试试。 |
| 未预期异常（全局兜底） | 出了点问题。这一步可以重来。 |
| 导出本机数据成功 | 本机数据已导出。 |

---

## 6. 待确认问题

| # | 问题 | 默认选项（不回复即按此执行） | 影响 |
|---|---|---|---|
| Q1 | 管理端角色分级的实现方式：单令牌 vs 双令牌（admin / viewer） | **双令牌**（`ADMIN_TOKEN` + `ADMIN_VIEWER_TOKEN`），无状态、零依赖 | R-04 / R-05 / R-11 |
| Q2 | 日志默认格式 | **生产 JSON、开发 text**（按 `NODE_ENV`），首行 `listening on` 始终纯文本 | R-02；影响日志平台接入 |
| Q3 | 反馈渠道：GitHub Issues 够不够？是否提供邮箱？ | **Issues 为默认**；`contactEmail` 由运营方填，不填则不渲染；不做站内表单 | R-10；`PRIVACY.md` §12 |
| Q4 | 生产 fail-fast 的边界：`ADMIN_TOKEN` 为空是否阻断启动？ | **不阻断，只警告**（管理端 404 是安全默认）；dev pepper / 关限流 / 令牌过短 才阻断 | R-01；Docker 快速启动体验 |
| Q5 | 管理后台 Web UI 本期是否必做 | **P1**：P0 完成且有余量再做；内测期以 API 为主 | R-09 |
| Q6 | 静态资源缓存策略：ETag 协商（每次 304）vs 文件名指纹（需改引用） | **ETag 协商**：js/css `max-age=0, must-revalidate`，媒体 1 天；指纹留给引入构建时 | R-14 |
| Q7 | 版本号策略：`SERVER_VERSION`/`package.json` 升 2.1.0；`contentVersion` 是否升 2.1.0？ | **`contentVersion` 保持 2.0.0**（避免报告快照与 v1 `schemaVersion` 主版本校验受影响；新增文案键不改变报告内容）；`REPORT_VERSION` 不变 | R-18；`about.version` 升 v2.1.0 |
| Q8 | 恢复码 / 多设备是否纳入 | **不纳入**（R-21） | — |
| Q9 | 是否允许在 `/api/health?deep=1` 暴露 `db.sizeBytes` 等数值给 viewer 令牌 | 允许（仅数值，不含路径） | R-03 / R-11 |

---

## 7. 上线检查清单（产品视角 · 运营方待办汇总）

阻塞级别：**A = 不完成不得对外开放**；B = 开放前应完成；C = 上线后 30 天内。

| # | 事项 | 负责方 | 阻塞 | 说明 / 依赖 |
|---|---|---|---|---|
| 1 | 域名、ICP 备案、公安备案；医疗健康内容是否需前置审批的书面判断 | 运营方 | A | G-P0-1a |
| 2 | 隐私政策 / 用户协议 / 免责声明定稿并填入主体、联系人、地址；托管为可访问 URL | 运营方 + 法务 | A | G-P0-1b / G-P1-6；工程侧 `about.privacyPolicyUrl` 指向它（R-10） |
| 3 | 对外口径：「筛查 / 自我观察 / 就医沟通」，无「诊断 / 治疗 / 准确率」 | 运营方 | A | G-P0-2；研发侧 `lint-copy` 守门 |
| 4 | 危机值守 SOP：谁看安全事件、多久看一次、升级路径、与当地热线/医院联系、复盘记录模板 | 运营方 | A | G-P0-4；数据面由 R-05 提供 |
| 5 | 生成式 AI：确认 `AGENT_MODE=scripted`，不接公网 LLM；若未来启用需先备案/安全评估 | 运营方 | A | G-P0-7 |
| 6 | 服务器 / 云账号 / TLS 证书 / 域名解析；只开 80/443 | 运营方 | A | DEPLOY §3–5 |
| 7 | 生产密钥：`ADMIN_TOKEN`、`ADMIN_VIEWER_TOKEN`、`CLIENT_HASH_PEPPER` 强随机并妥善保管（secret manager / 600 文件） | 运营方 | A | R-01 会校验 |
| 8 | 反代后 `TRUST_PROXY=1`；WAF / 云防护；渗透测试或等保差距评估 | 运营方 + 安全 | B（渗透/等保 A 若面向公众长期运营） | G-P0-5a/5c |
| 9 | 告警接入：`/api/health` 连续 3 次失败、429/5xx 激增、磁盘 >80%、备份失败 | 运营方 | B | R-03 / R-11 提供数据面 |
| 10 | 备份：timer 安装、备份目录 700、加密、至少 1 份异地/离线；上线前做一次**停服恢复演练** | 运营方 + 工程 | B | R-08；人工演练记录留档 |
| 11 | GitHub 仓库 token 加 `workflow` scope 并推送 `.github/workflows/ci.yml`；确认 Actions 运行成功 | 运营方 | B | R-07 |
| 12 | Pages 静态站与自托管后端版本一致；关于页 / 设置页文案为最终版 | 工程 + 运营方 | B | R-18 |
| 13 | 浏览器真机矩阵人工冒烟：iOS Safari、Android Chrome、Firefox、桌面 Safari（主流程 + 筛查 + 报告打印） | QA | B | QA 报告 §10.6 未测项 |
| 14 | 性能基线：首帧 <1.2s、落笔 <50ms、内存 <120MB 在 1440 与 390 各测一次并记录 | QA | B | SPEC §4 预算仪器化（人工即可） |
| 15 | 压测：100 并发读 / 10 并发写下 p95 与错误率 | QA + 运营方 | B | 单实例容量基线 |
| 16 | 反馈邮箱 / Issues 模板；客服响应时限（隐私政策写 15 个工作日） | 运营方 | B | R-10 |
| 17 | 内容更新流程与版权素材年度复核（画作公有领域、古琴录音 CC BY 2.5 署名） | 运营方 | C | CREDITS.md |
| 18 | 用户备注 / 对话展示侧内容安全巡检机制（人工抽查，默认不落库所以仅本机） | 运营方 | C | G-P0-10 |
| 19 | 未成年人条款与适龄说明 | 运营方 + 法务 | B | G-P1-6 |
| 20 | 镜像/运行时安全更新节奏（Node 24 minor 跟进） | 运营方 | C | SECURITY T11 |
| 21 | 值班表与应急联系人（SECURITY §7 Runbook 对应人） | 运营方 | B | — |

---

## 8. 风险与建议（给主理人）

| 风险 | 等级 | 说明 | 缓解 |
|---|---|---|---|
| 范围蔓延：管理后台 UI、Service Worker、拆分 journey.js 都「看起来该做」 | 中 | 任一项都会吃掉 30% 以上工期且与上线阻塞无关 | 本 PRD 把它们放 P1/P2 并给出不做的理由；P0 严格限定 9 条 |
| R-01 fail-fast 与 Docker 快速启动冲突 | 低 | 镜像固定 `NODE_ENV=production`，compose 不带 pepper 会启动失败 | 这是预期行为；compose 注释 + DEPLOY 明示；QA 增加一条「缺 pepper 启动失败」检查 |
| R-02 日志改造触及所有后端模块 | 中 | `routes-v2.mjs`/`store.mjs`/`agent-bridge.mjs` 都要换成注入 logger | 保留 `text` 格式为开发默认，现有日志断言不改；先做 logger 模块与单测再替换调用点 |
| R-06 删除流程改动影响已验收 E2E（按钮二连击） | 低 | `tests/e2e` 可能依赖「再点一次确认删除」 | 实现时同步更新 E2E 断言；历史页与设置页复用同一浮层组件 |
| 静态缓存双头（nginx + 后端） | 低 | 已存在；R-14 修 | — |
| 时间参数收紧（R-16）误伤「本机先生成、稍后上传」 | 低 | `generatedAt` 允许过去 400 天（> `RETENTION_DAYS`） | 若有更早上传需求再放宽 |

**最大风险（一句话）**：P0 九条里有六条在 `server/`，而后端测试的风格是「对现有行为逐字断言」——任何日志格式、健康检查字段、管理端鉴权顺序的改动都可能牵动旧断言。建议架构师在拆任务时把「旧测试断言不改」作为硬约束，新行为一律用新增测试覆盖。
