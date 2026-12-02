# 墨馆 ink-museum v2.1 · 增量架构设计（ARCH_V2.1）

| 项 | 值 |
|---|---|
| 版本 | v2.1.0（基线 v2.0.0 源码快照，commit `657aead`） |
| 日期 / 作者 | 2026-12-02 · 高见远（Gao）· 架构师 |
| 输入 | `docs/PRD_V2.1.md`（R-01～R-19）、主理人对 §6 Q1–Q9 的拍板、`server/*.mjs` / `js/*.js` / `scripts/*` / `deploy/*` / 全部测试源码（只读核查） |
| 输出 | 本文件。**不改任何源码** |
| 语言 | 简体中文；标识符英文 |

---

## 0. 结论摘要（先读这一节）

| # | 决策 | 依据 |
|---|---|---|
| D1 | **数据库 schema 不变，`PRAGMA user_version` 保持 1**。不新增表/列；现有索引足够本期全部新查询 | `v2-db.test.mjs:44` 对表集合做了 `deepEqual`（新增表会破坏旧断言）；新查询全部命中现有索引或为管理端小表查询 |
| D2 | **日志：`createLogger` 在 `createApp()` 内创建，`options.logger` 语义不变 = 输出 sink**。测试传入的 `testLogger` / `createCapturingLogger()` 原样可用，text 格式保留 `GET /api/admin/stats` 与 `rid=` 字样 | `v2-security.test.mjs:73-99` 脱敏断言依赖 `info` 行文本；`entry.test.mjs` 依赖首行 `listening on` |
| D3 | **首行纯文本切换机制放在 `server/index.mjs`**：横幅前所有 sink 输出进缓冲，横幅写出后一次性回放；`createApp()` 本身无横幅概念 | 测试直接调 `createApp()`，不能在 `createApp` 里延迟输出 |
| D4 | **管理鉴权抽到新文件 `server/admin-auth.mjs`**（`createAdminAuth`），`routes-v2.mjs` 的 `requireAdmin/adminState/audit` 改为调用它；新只读端点放新文件 `server/routes-admin.mjs` | `routes-v2.mjs` 已 460 行，R-17 阈值 700；本期新增约 300 行路由必须分文件 |
| D5 | **鉴权顺序：405 → 404（未配置令牌 / 只配 viewer 却访问写端点）→ 429（`adminAuth` 桶满）→ 401（凭证错，计失败 + 审计）→ 429（读桶）→ 200** | PRD R-04「404 → 429 → 401 → 200」；现有 `v2-export-admin.test.mjs` 16 项全部兼容（逐条核对见 §3.2） |
| D6 | **`adminAuth` 桶需要「不计数地探测」**：`ratelimit.mjs` 新增 `peek(key, now)`，`consume()` 不变 | 「成功不计、失败计 1」无法只用 `consume` 实现 |
| D7 | **深检鉴权降级**：`/api/health?deep=1` 无令牌 / 令牌错 → 浅检 **200** + `deep:false` + `X-Health-Depth: shallow`；令牌错照常计 `adminAuth` 失败桶（桶满只记日志，不改状态码） | 主理人 Q9 补充：health 不得因鉴权返回 401 |
| D8 | **`http.error` 不在 throw 点记录，而是在 `res.on('finish')` 统一记录**：`sendError()` 在 `res` 上打 `__errorCode` 标记，`sendUnknownError()` 打 `__errorStack` 标记 | 一处覆盖 400/401/403/404/405/413/415/429/500，`rid` 与 `http.access` 天然一致 |
| D9 | **静态缓存：js/mjs/css → `public, max-age=0, must-revalidate`；其余非 HTML（图片/音频/webmanifest/JSON）保持 `public, max-age=3600`**；全部静态响应加 `ETag`/`Last-Modified`/304 | PRD 的「媒体 1 天」会破坏 `v2-security.test.mjs:198` 与 `static.test.mjs:45` 的 `/max-age=3600/` 断言；js/css 改 0 **会破坏 `static.test.mjs:45` 对 3 个 js/css 条目的断言** → 见 §8 待明确 #1（需主理人批准改这一行断言） |
| D10 | **R-16(a) `generatedAt` 默认只加未来上界（now+5min），不加 400 天下界** | `v2-export-admin.test.mjs:272-280` 用 `generatedAt: '2020-01-01'` 期望 201；见 §8 待明确 #2 |
| D11 | **R-16(d) 前端只在 `/api/health.features.consentVersion` 存在时才带 `consent.version`** | 避开「Pages 先、后端后」灰度顺序下 v2.1 前端打 v2.0 后端被 400 的风险 |
| D12 | **E2E：没有任何现有 `tests/e2e/*` 文件依赖「删除云端数据」按钮二连击**（grep 证据见 §5 批次 D 说明），R-06 删除流程改动**不需要**同步修改既有 E2E | — |

---

## 1. 实现方案总览

### 1.1 难点分析与技术选型

| 难点 | 现状（源码核实） | 方案 |
|---|---|---|
| 结构化日志不破坏旧断言 | `app.mjs:361-366` 仅 `/api/*` 记 `[ink-museum] METHOD path status msms rid=X`；`routes-v2.mjs:126` `void logger`；`sendUnknownError` 打整段栈 | 新 `server/logger.mjs`：事件 → 固定字段；text 格式首段与现状逐字相同；JSON 一行一条。所有 `console.*` 调用点改走注入 logger |
| 首行就绪信号 | `index.mjs:20-39` 一次性 `write` 横幅；`entry.test.mjs:36/61` 正则匹配 `listening on` | `index.mjs` 用「缓冲 sink」启动，横幅后 `release()` 回放；`createApp` 无感知 |
| 配置 fail-fast 不半初始化 | `createApp()` 第一件事就是 `openStore`（会建库） | `assertProductionConfig()` 在 `openStore` **之前**调用；错误 → 抛 `ConfigError` → `index.mjs` 现有 catch 打印并 `exit(1)` |
| health 探 DB 但不能被鉴权卡住 | `healthPayload()` 固定 `ok:true` | `store.ping()`（同步 `SELECT 1 FROM schema_meta LIMIT 1`）；深检鉴权走 `adminAuth.checkDeep()`，失败降级浅检 |
| 双令牌 + 失败桶 + 审计，且旧 16 项管理端测试不改 | `requireAdmin(req)` 单令牌；无桶无审计 | `createAdminAuth()`：`peek → 比对 → 失败 consume + audit + log`；`X-Admin-Role` 回显 |
| 新端点不能把 `routes-v2.mjs` 撑过 700 行 | 460 行 | 新文件 `routes-admin.mjs`（管理只读 + metrics）；客户端数据权利端点留在 `routes-v2.mjs`（约 +70 行） |
| 删除流程二连击 → 确认浮层 | `settings.js:403-430`、`history.js:367-402` 各自实现二连击 | 新 `js/confirm.js` 通用确认浮层（基于 `ui.js#openOverlay` 栈，可叠在设置/记录浮层之上）；两处改调用它 |
| standalone 拼接约束 | `build-standalone.mjs` 只从 `js/main.js` 收集依赖图；拼接后全模块共享一个作用域 | 新前端模块只被 `main.js` 图引用；顶层标识符加唯一前缀（`DIAG_`/`CFM_`/`DEX_`）；`js/admin/*`、`content/admin.js` 不被 `main.js` 引用即天然排除，并在 build 脚本加硬断言 |
| 零依赖 | — | 全部用 `node:` 内置模块；无新 npm 包 |

架构模式不变：后端「组装根 `createApp` → 路由模块 → store → db」分层；前端「`main.js` 组装 `ctx` → 各浮层模块只读 `ctx`」。

### 1.2 模块划分图

```mermaid
flowchart LR
  subgraph CLI["server/index.mjs（CLI）"]
    BUF[deferredSink 缓冲 sink]
    BANNER[纯文本横幅 + release]
  end
  subgraph APP["server/app.mjs（createApp 组装根）"]
    CFGCALL[assertProductionConfig<br/>在 openStore 之前]
    LOG[[createLogger]]
    FINISH[res.on finish<br/>http.access / http.error / metrics.recordHttp]
    HEALTH[/api/health 浅检/深检/503]
  end
  subgraph CFG["server/config.mjs"]
    ACFG[assertProductionConfig]
    NEWENV[新 env: ADMIN_VIEWER_TOKEN LOG_FORMAT LOG_LEVEL<br/>ADMIN_AUTH_LIMIT_* NODE_ENV CSP_REPORT_URI]
  end
  subgraph LOGMOD["server/logger.mjs（新）"]
    FMT[text / json 格式化]
  end
  subgraph AUTH["server/admin-auth.mjs（新）"]
    RA[requireAdmin req,res,role]
    AS[adminState]
    AU[audit / noteFailure]
  end
  subgraph V2["server/routes-v2.mjs"]
    CLIENTS[/api/clients/me GET / export]
    OLD[/api/reports /admin export,stats,purge ...]
  end
  subgraph ADMIN["server/routes-admin.mjs（新）"]
    SE[/admin/safety-events]
    AU2[/admin/audit]
    AR[/admin/reports]
    MET[/api/metrics]
  end
  subgraph STORE["server/store.mjs"]
    PING[ping / dbStats]
    PAGE[listSafetyEventsPage / listReportsAdminPage / listAuditPage]
    BYC[*ByClient 系列]
  end
  subgraph METRICS["server/metrics.mjs（新）"]
    RING[环形 1024 / 10min]
  end
  DB[(SQLite user_version=1)]
  RL["server/ratelimit.mjs（+peek, +name）"]
  STATIC["server/static.mjs（ETag/304/Cache-Control）"]
  SEC["server/security.mjs（+CSP report-uri 可选）"]

  BUF -->|logger sink| LOG
  CFGCALL --> ACFG
  CFGCALL -->|ok| LOG
  LOG --> FMT
  LOG -->|info/warn/error| V2
  LOG --> ADMIN
  LOG --> STORE
  FINISH --> LOG
  FINISH --> RING
  APP --> V2
  APP --> ADMIN
  APP --> AUTH
  APP --> STATIC
  APP --> SEC
  V2 --> AUTH
  ADMIN --> AUTH
  HEALTH --> PING
  HEALTH --> AUTH
  V2 --> STORE
  ADMIN --> STORE
  ADMIN --> MET
  MET --> RING
  AUTH --> RL
  V2 --> RL
  APP --> RL
  STORE --> DB
```

### 1.3 新增 / 修改文件清单

> 「修改」只写改哪一段；行号为 v2.0.0 快照行号，供定位。

#### 后端

| 路径 | 类型 | 改动点 |
|---|---|---|
| `server/logger.mjs` | **新建** | `createLogger({ format, level, out, now })`、`formatText(record)`、`formatJson(record)`、`recordFromArgs(level, args)`、`msgFor(record)` |
| `server/admin-auth.mjs` | **新建** | `createAdminAuth({ config, limiters, store, log, now })` → `{ requireAdmin, adminState, audit, noteFailure, rolesConfigured }` |
| `server/routes-admin.mjs` | **新建** | `createAdminRoutes({ config, store, log, now, adminAuth, metrics, gate })` → `{ handle(req,res,url,method) }`：3 个管理只读 + `/api/metrics` |
| `server/metrics.mjs` | **新建** | `createMetrics({ windowMs, capacity, now })` → `{ recordHttp, recordRateLimit, recordAdminAuthFailure, snapshot }` |
| `server/config.mjs` | 修改 | `SERVER_VERSION='2.1.0'`（L12）；`DEFAULTS` 加 `adminViewerToken/logLevel/adminAuthLimit`（L25-60）；`CONFIG_OVERRIDE_KEYS`/`LIMIT_KEYS` 加新键（L62-73）；`resolveConfig` 读 `ADMIN_VIEWER_TOKEN/LOG_FORMAT/LOG_LEVEL/ADMIN_AUTH_LIMIT_*/NODE_ENV/CSP_REPORT_URI`，派生 `isProduction/logFormat/adminEnabled/adminRoles`（L132-231）；新增 `assertProductionConfig(config)`、`class ConfigError` |
| `server/ratelimit.mjs` | 修改 | `createRateLimiter` 返回值加 `name` 与 `peek(key, now)`；`createNoopLimiter` 加 `peek` |
| `server/http-util.mjs` | 修改 | `sendError` 打 `res.__errorCode`（L47-49）；`sendUnknownError` 打 `res.__errorStack`，仅在 headersSent 分支直接打日志（L52-60）；新增导出 `encodeCursor/decodeCursor/parseLimitParam`（从 `app.mjs`/`routes-v2.mjs` 复制实现，原处不动） |
| `server/security.mjs` | 修改 | `applySecurityHeaders(res, reportUri = '')`：`reportUri` 非空时 CSP 追加 `; report-uri <uri>`；`CSP_POLICY` 常量不变 |
| `server/app.mjs` | 修改 | `createApp`：L92 后插入 `assertProductionConfig`；创建 `log`（替代 `logger` 传给下游）；新增 `adminAuth/metrics/adminRoutes`；`healthPayload()` 重写为 `healthPayload({ deep, diskOk })` + `handleHealth()`；`rateLimited()` 打 `res.__bucket` 并记 `ratelimit.blocked`；`handleRequest`：L347 传 `config.cspReportUri`；L361-366 finish 钩子重写（全路径 access、≥400 error、metrics）；`/api/health` 分支改 `handleHealth`；`/api/clients/me*`、`/api/metrics`、`/api/admin/*` 之外的路由分发顺序：v2 → adminRoutes；catch 分支删掉直接 `sendUnknownError` 之外的日志 |
| `server/routes-v2.mjs` | 修改 | 删除 L61-65 `safeEqual`、L154-189 `readAdminCredential/adminState/requireAdmin/audit`（移到 admin-auth）；`createV2Routes` 签名加 `adminAuth, metrics`；`gate()` 记 `ratelimit.blocked` + `metrics`；`createReport/agentChat` 记 `safety.event`；`exportReport` 的 `adminState` 改用 `adminAuth.adminState`；`adminExport/adminStats/adminPurge` 改 `adminAuth.requireAdmin(req,res,'admin')` + `adminAuth.audit`；`readIsoParam` 后新增 `readRange()`（since<until 校验）用于 admin export；`/api/clients/me` 分支加 GET（summary）与 `/api/clients/me/export`；`validateReportRequest` 传 `consentVersion/now` |
| `server/reports.mjs` | 修改 | `readConsent(value, { consentVersion })`：允许可选 `version` 字段（字符串，提供时必须相等，否则 `invalid_consent`）；`validateReportRequest` 加 `now` 参数做 `generatedAt ≤ now+5min` 上界（`invalid_time`） |
| `server/store.mjs` | 修改 | `openStore` 新增：`ping()`, `dbStats()`, `countScrollsByClient`, `countSafetyByClient`, `listScrollsByClient`, `listSafetyEventsByClient`, `listSafetyEventsPage`, `listReportsAdminPage`, `listAuditPage`；新增 3 条 prepared statement（`countScrollsByClient`, `countSafetyByClient`, `listScrollsByClient`），分页查询用 `db.prepare` 动态构建（白名单片段） |
| `server/db.mjs` | 修改 | 仅 `migrate()` L139 与 `importLegacyScrolls()` L333-334 的日志调用改为结构化事件 `{event:'db.migrate'|'db.legacy_import'|'db.legacy_import_skipped'}`；schema/迁移逻辑**不动** |
| `server/agent-bridge.mjs` | 修改 | L88/L103/L109/L155 四处 `logger?.warn?.('...')` 改为 `logger?.warn?.({ event:'agent.load_failed'|'agent.invalid_export'|'agent.init_failed'|'agent.fallback', reason })` |
| `server/static.mjs` | 修改 | `ASSET_CACHE` 拆为 `REVALIDATE_CACHE='public, max-age=0, must-revalidate'` 与 `ASSET_CACHE='public, max-age=3600'`；`serveStatic` L189-198 改为：读 stat → 计算 `ETag`/`Last-Modified` → 命中 `If-None-Match`/`If-Modified-Since` → 304；按扩展名选 Cache-Control；`/admin` → `/admin.html` 别名（R-09） |
| `server/index.mjs` | 修改 | L13 `startServer({ logger: bufferedSink })`；横幅新增一行 `  配置     ${env} · 警告 N 条`；横幅后 `bufferedSink.release()`；`server.start/stop` 走 logger；`shutdown` 的 `console.log` 保留（退出路径不在日志契约内） |
| `server/tests/helpers.mjs` | 修改 | `RELAXED_LIMITS` 加 `adminAuth: { max: 1000, windowMs: 60000 }`；新增 `TEST_VIEWER_TOKEN`、`createJsonCapturingLogger()`（按 level 分别收集 + `parseRecords()`）、`startTestApp(t, overrides)` 不变；新增 `startProductionCli({ env, dataDir })`（spawn 版，返回 `{ stdout, stderr, exitCode }`） |

#### 前端

| 路径 | 类型 | 改动点 |
|---|---|---|
| `js/api.js` | 修改 | 新增 `makeRequestId()`；`fetchJson` 注入 `X-Request-Id` 并返回 `{ response, data, rid }`；新增 `mapHttpError(status, data, rid, retryAfterSec)`、`getRemoteSummary()`、`exportRemoteData(format)`；`saveReportRemote` 失败返回 `{ id:null, stored:false, report:null, error:{ status, code, rid, retryAfterSec, network } }`（不再返回 `null`）；`deleteRemoteData()` 返回 `{ ok, deleted?, error? }` |
| `js/diag.js` | **新建** | `DIAG_KEY='ink-museum.diag.v1'`、`DIAG_MAX=20`；`summarizeUa(ua)`、`recordDiag(entry, storage)`、`readDiagnostics(storage)`、`installDiagnostics({ storage, version, getStep, userAgent, now })`、`diagnosticsText(storage, { version })`、`copyText(text)` |
| `js/confirm.js` | **新建** | `openConfirmDialog(options)` → 浮层 wrapper；`confirmTheme(wrapper)` |
| `js/data-export.js` | **新建** | `buildLocalExportBundle({ reports, scrolls, now, appVersion, contentVersion })`、`exportFilename(prefix, date)`、`downloadJson(value, filename)`、`formatCounts(template, counts)` |
| `js/settings.js` | 修改 | `setgBuildData`（L375-433）重写为「本机行 + 云端块（三态）+ 确认浮层」；`setgBuildAbout`（L435-445）加「复制诊断信息」「联系与反馈 → 关于」；删二连击的云端分支 |
| `js/history.js` | 修改 | `histBuildCloudSection`（L357-429）：删除按钮改 `openConfirmDialog`；失败态行内提示 |
| `js/main.js` | 修改 | `ctx` 新增 `getRemoteSummary / exportRemoteData / openAbout / currentStep / copyDiagnostics`；`ctx.saveReport` 处理 `result.error`；`ctx.deleteServerData` 新契约；`buildAboutBody` L421 后插入「联系与反馈」段；启动段 L510 后调用 `installDiagnostics` |
| `js/report-ui.js` | 修改 | L592-611 `finish(ok, id, error)`：`!ok && error` → `repNotify(ctx, mapHttpError(...))`，否则维持 `SCREENING_UI.saveFailed`；L645-650 透传 `result.error` |
| `content/content.js` | 修改 | `about.version='v2.1.0'`；`about` 加 `contactTitle/contactText/feedbackUrl/contactEmail/privacyPolicyUrl/feedbackLabel/emailLabel/privacyPolicyLabel`；`about.credits` 与 `ethics.credits` 改出处文案（R-19）；`settings` 加 R-06/R-10/R-15 全部文案键；新增顶层 `errors` 对象；`ui.cancel` |
| `content/admin.js` | **新建**（批次 H） | `ADMIN_CONTENT` |
| `js/admin/main.js`、`js/admin/api.js`、`js/admin/views.js` | **新建**（批次 H） | 管理后台（仅 server 模式；不进 standalone） |
| `css/admin.css`、`admin.html` | **新建**（批次 H） | 无内联脚本/样式 |

#### 脚本 / 部署 / 文档 / 测试

| 路径 | 类型 | 改动点 |
|---|---|---|
| `scripts/check-size.mjs` | **新建** | 零依赖行数门禁 |
| `scripts/backup.mjs` | 修改 | `parseArgs` 加 `--keep-days`；`runBackup` 末尾 `pruneBackups()`；摘要加 `pruned/prunedCount`；`manifest.app.version` 改为 `import { SERVER_VERSION } from '../server/config.mjs'` |
| `scripts/backup-drill.mjs` | **新建** | 恢复演练 |
| `scripts/lint-copy.mjs` | 修改 | L36 缺失文件 → `errors.push`；`targets` 加 `'content/admin.js'` |
| `scripts/validate-content.mjs` | 修改 | `REQUIRED_FILES` 加 `js/diag.js, js/confirm.js, js/data-export.js, server/logger.mjs`；新增 `about.feedbackUrl/contactEmail/privacyPolicyUrl` 校验 |
| `scripts/build-standalone.mjs` | 修改 | `collect(entryAbs)` 之后加断言：模块图不得含 `js/admin/`、`content/admin.js` |
| `package.json` | 修改 | `version` 2.1.0；scripts 加 `check:size`、`check` 串入 `check:size`、`backup:drill`、`qa:v21` |
| `.env.example` | 修改 | 新 env 清单（§7.2） |
| `.github/workflows/ci.yml` | **新建** | 基于 `deploy/github-actions-ci.yml` |
| `deploy/github-actions-ci.yml` | **删除** | — |
| `deploy/Dockerfile` | 修改 | `FROM node:24.<minor>-slim`（实现时取 Docker Hub 最新 24.x）；label version 2.1.0；`COPY admin.html ./`（批次 H） |
| `deploy/docker-compose.yml` | 修改 | `image: ink-museum:2.1.0`；`init/read_only/tmpfs/cap_drop`；注释 pepper/viewer 必填 |
| `deploy/nginx.conf` | 修改 | L93-97 静态 location 删 `expires 1h` 与 `add_header Cache-Control` |
| `deploy/mozhu.service` | 修改 | 注释形式 `MemoryMax/TasksMax` 建议值 |
| `deploy/mozhu-backup.service`、`deploy/mozhu-backup.timer` | **新建** | — |
| `deploy/logrotate/mozhu.conf`、`deploy/journald-mozhu.conf` | **新建** | — |
| `docs/RELEASE.md` | **新建** | 发布手册 |
| `docs/DEPLOY.md`、`docs/API.md`、`docs/SECURITY.md`、`docs/PRIVACY.md`、`README.md` | 修改 | 见任务 T16 |
| 新增测试文件 | **新建** | `server/tests/logger.test.mjs`、`v2-logging.test.mjs`、`config-production.test.mjs`、`v2-health.test.mjs`、`v2-admin-auth.test.mjs`、`v2-admin-read.test.mjs`、`v2-metrics.test.mjs`、`v2-clients-export.test.mjs`、`v2-validation-time.test.mjs`、`static-cache.test.mjs`；`tests/unit/web-api-error.test.mjs`、`web-diag.test.mjs`、`web-data-export.test.mjs`、`web-content-v21.test.mjs`、`check-size.test.mjs`、`backup-drill.test.mjs`、`web-admin-core.test.mjs`；`tests/e2e/v2-data-rights.mjs`、`v2-about-contact.mjs`、`v2-admin-ui.mjs`；修改 `server/tests/static.test.mjs`（仅 §8 #1 获批时）、`tests/e2e/copy-audit.mjs`（+「CC BY」断言）、`tests/e2e/v2-deploy-check.mjs`（+备份演练 / Docker / 只读根） |

---

## 2. 数据结构变更

### 2.1 表 / 列 / 索引：**无变更**

| 结论 | 论证 |
|---|---|
| `PRAGMA user_version` 保持 `1`，`DB_SCHEMA_VERSION` 不动 | `v2-db.test.mjs:39-45` 断言 `user_version === DB_SCHEMA_VERSION` 且表集合 `deepEqual(EXPECTED_TABLES)`；本期没有需要持久化的新实体 |
| 新查询全部可用现有索引或为管理端小表查询 | `safety_events(created_at)`、`reports(generated_at)`、`reports(client_hash)`、`scrolls(client_hash)`、`admin_audit(created_at)` 均已建；`source/kind/safety_flag/consent` 过滤在千行级表上全扫可接受 |
| `consent.version` 不落库 | `reports` 表无此列；校验通过即可，`makeReportRecord` 只用 `consent.store/research` |
| `admin_auth_failed` 审计行 | 复用 `admin_audit(action, target=NULL, ip_hash)` |

### 2.2 `admin_audit.action` 枚举（文档化到 `store.mjs` 头注释与 `API.md §8`）

| action | 写入点 | target | 起始版本 |
|---|---|---|---|
| `admin_export` | `adminExport` | `format=<jsonl\|csv>;count=<n>;since=<iso\|空>;until=<iso\|空>` | v2.0 |
| `admin_purge` | `adminPurge` | `before=<iso>;deleted=<n>` | v2.0 |
| `admin_auth_failed` | `adminAuth.requireAdmin` 失败 / `adminState==='invalid'` | `NULL` | **v2.1 新增** |

> 管理只读查询（R-05）**不写审计**：内测期 1–2 名运营者，审计噪音大于价值；若后续需要再加 `admin_read`（预留枚举名，不实现）。

### 2.3 前端存储键

| 键 | 用途 | 版本 |
|---|---|---|
| `ink-museum.diag.v1` | 诊断环形缓冲（最近 20 条） | **v2.1 新增** |
| `ink-museum.admin.token`（`sessionStorage`） | 管理后台令牌（关标签即失效） | **v2.1 新增**（批次 H） |
| `ink-museum.session.v1` / `gallery.v1` / `reports.v1` / `settings.v1` / `onboarded.v2` / `agent.v1` | 不变；`clearAll()` 的清理列表**不加** `diag.v1`（诊断信息不属于用户内容，清空本机记录后仍可复制给客服；在「隐私」文案里说明） | — |

---

## 3. 接口设计

### 3.1 HTTP 端点表（新增 / 变更）

鉴权角色：`admin` = 仅 `ADMIN_TOKEN`；`viewer` = `ADMIN_TOKEN` 或 `ADMIN_VIEWER_TOKEN`；`client` = `X-Client-Id`；`public` = 无。
限流桶：`read` 120/min、`report` 30/10min、`adminAuth` 10/15min（仅失败计数）。

| 方法 | 路径 | 鉴权 | 桶 | 请求 | 成功响应 | 错误码 | 来源 |
|---|---|---|---|---|---|---|---|
| GET | `/api/health` | public | 豁免 | — | 200 浅检 payload（§3.5） | 503 `db_unavailable` | R-03 变更 |
| GET | `/api/health?deep=1` | viewer/admin（无/错令牌降级浅检） | 豁免 | — | 200 深检 payload；降级时 `deep:false` + `X-Health-Depth: shallow` | 503 `db_unavailable` | R-03 新增 |
| GET | `/api/metrics` | viewer（未配置任何令牌 → 404） | 豁免（访问日志 debug 级） | — | 200 `{time, uptimeSec, http, rateLimit, admin, safety, dbStats, memory}` | 404 `not_found` / 401 `unauthorized` / 429 `rate_limited` | R-11 |
| GET | `/api/clients/me` | client | read | `X-Client-Id` | 200 `{reports:n, scrolls:m, safetyEvents:k}` | 400 `invalid_client_id` | R-06 |
| GET | `/api/clients/me/export?format=json\|csv` | client | read | `X-Client-Id` | 200 附件 `ink-museum-my-data-<YYYY-MM-DD>.json\|.csv`（形状见下） | 400 `invalid_client_id` / `invalid_format` | R-06 |
| DELETE | `/api/clients/me` | client | report | — | 200 `{deleted:{reports,scrolls,safetyEvents}}`（不变；幂等已验证） | 400 `invalid_client_id` | 不变 |
| GET | `/api/admin/safety-events?since=&until=&source=report\|agent&limit=50&cursor=` | viewer | read | — | 200 `{items:[{id,createdAt,source,reasons:[...],reportId\|null}], total, nextCursor}` | 400 `invalid_time`/`invalid_source`/`invalid_limit`/`invalid_cursor`；404/429/401 | R-05 |
| GET | `/api/admin/audit?limit=50&cursor=&action=` | viewer | read | — | 200 `{items:[{id,createdAt,action,target,ipHashPrefix(8 hex)}], total, nextCursor}` | 同上（`invalid_action`） | R-05 |
| GET | `/api/admin/reports?since=&until=&kind=screening\|journey&safety=0\|1&limit=50&cursor=` | viewer | read | — | 200 `{items:[{id,kind,generatedAt,phq9,gad7,band,safety,adviceTier,title,consentStore,consentResearch}], total, nextCursor}` | 同上（`invalid_kind`/`invalid_safety`） | R-05 |
| GET | `/api/admin/export`、`/api/admin/stats` | **stats 改 viewer**；export 仍 admin | read | — | 不变；新增响应头 `X-Admin-Role` | 404/429/401（§3.2） | R-04 变更 |
| POST | `/api/admin/purge?before=` | admin | report | — | 不变 | `before > now` → 400 `invalid_time`（新增） | R-04/R-16 变更 |
| GET | `/api/reports/:id/export` | admin 或 client | read | — | 不变 | viewer 令牌 → 401（与错令牌同语义） | R-04 变更 |
| POST | `/api/reports` | client | report | `generatedAt ≤ now+5min`；`consent.version?` | 不变 | 400 `invalid_time` / `invalid_consent` | R-16 变更 |
| GET | `/admin` | public（静态） | — | — | 200 `admin.html` | — | R-09 |
| 全部静态 | `/js/*` `/css/*` … | public | — | `If-None-Match` / `If-Modified-Since` | 200 带 `ETag`/`Last-Modified`/分级 `Cache-Control`；304 无 body | — | R-14 |

**管理只读端点通用规则**（`routes-admin.mjs`）：`limit` 缺省 50、上限 200（超过截断，`limit=abc`/`0` → 400 `invalid_limit`）；`cursor` 复用 `o:<offset>` base64url 编码（`http-util.mjs` 新导出）；`since/until` 经 `canonicalIso`，二者都给且 `since ≥ until` → 400 `invalid_time`；枚举参数非法 → 400 `invalid_<param>`。

**`/api/clients/me/export?format=json` 形状**：

```json
{
  "exportedAt": "2026-12-02T10:00:00.000Z",
  "schemaVersion": "2.1.0",
  "app": "ink-museum",
  "reports": [{ "report": { "...完整报告对象": "..." }, "meta": { "id": "...", "kind": "screening", "createdAt": "...", "generatedAt": "...", "safetyFlag": false, "safetyReasons": [], "consent": { "store": true, "research": false }, "durationMs": 180000 } }],
  "scrolls": [{ "id": "...", "sceneId": "spring", "mood": "quiet", "createdAt": "...", "imageUrl": "/api/scrolls/<id>/image.webp", "image": { "type": "webp", "mime": "image/webp", "bytes": 1234, "sha256": "..." }, "pre": {}, "post": {}, "ink": {}, "schemaVersion": "1.0.0", "contentVersion": "2.0.0" }],
  "safetyEvents": [{ "createdAt": "...", "reasons": ["phq9_item9"], "source": "report" }]
}
```

- `reports[].meta` = `toReportMeta(record)`（不含 `clientHash`、`userNote`）；`scrolls[]` = `toDetailRecord(record)` **删去 `clientIdHash`** 并加 `imageUrl`；**不含** clientId 原文、`client_hash`、IP、墨侍对话、base64 图片。
- `format=csv`：`rowsToCsv(records.map(r => flattenReportForCsv(r.report)))`（UTF-8 BOM + CRLF，与 `/api/reports/:id/export?format=csv` 同列）；画卷与安全事件不进 CSV（在 JSON 里）。
- client B 请求得到 `reports.length=0`（不泄漏存在性）。

### 3.2 `requireAdmin(req, res, role = 'admin')` → `'admin' | 'viewer'`

```
createAdminAuth({ config, limiters, store, log, now })
  rolesConfigured()  → { admin: Boolean(config.adminToken), viewer: Boolean(config.adminViewerToken) }
  adminState(req)    → 'none' | 'disabled' | 'ok' | 'invalid'   // 'ok' 仅当凭证 === ADMIN_TOKEN（viewer 令牌 → 'invalid'）
                        'invalid' 时调用 noteFailure(req)
  noteFailure(req)   → gate = limiters.adminAuth.peek(ip)
                       if (!gate.allowed) log.warn({event:'ratelimit.blocked', bucket:'adminAuth', rid, retryAfterSec}); return
                       limiters.adminAuth.consume(ip, now())
                       log.warn({event:'admin.auth_failed', rid, ipHashPrefix: ipHashOf(pepper, ip).slice(0,8)})
                       if (config.adminToken) store.insertAudit({ createdAt, action:'admin_auth_failed', target:null, ipHash })
  requireAdmin(req, res, role = 'admin')
    1. tokens = rolesConfigured()
       if (!tokens.admin && !tokens.viewer)                      → throw HttpError(404,'not_found','没有这个接口')   // 不计桶、不审计
       if (role === 'admin' && !tokens.admin)                    → throw HttpError(404,'not_found','没有这个接口')   // 只配 viewer：写端点 404
    2. gate = limiters.adminAuth.peek(ip, now())
       if (!gate.allowed) { log.warn({event:'ratelimit.blocked', bucket:'adminAuth', rid, retryAfterSec});
                            throw HttpError(429,'rate_limited', `请求太频繁，请 ${gate.retryAfterSec} 秒后再试`, { 'Retry-After': String(gate.retryAfterSec) }) }
    3. credential = readAdminCredential(req)   // Authorization: Bearer <t> 或 X-Admin-Token（从 routes-v2 原样搬入）
       matched = credential === null ? null
               : (tokens.admin    && safeEqual(credential, config.adminToken))         ? 'admin'
               : (tokens.viewer && safeEqual(credential, config.adminViewerToken))     ? 'viewer' : null
    4. if (matched === null || (role === 'admin' && matched === 'viewer')) {
         noteFailure(req);                                       // 计桶 + 日志 +（ADMIN_TOKEN 已配置时）审计
         throw HttpError(401,'unauthorized','管理令牌无效')
       }
    5. res.setHeader('X-Admin-Role', matched); return matched
  audit(req, action, target)   → store.insertAudit(...); log.info({ event:'admin.action', action, rid, target })
```

**与现有 `v2-export-admin.test.mjs` 16 项逐条核对**：

| 测试 | 新实现行为 | 结果 |
|---|---|---|
| L86-113 导出权限：`adminHeaders('wrong-token')` → 401 | `adminState` → `invalid` → 401；顺带计 1 次失败桶（桶 10，不影响） | ✅ |
| L168-179 `ADMIN_TOKEN` 为空 → 三接口 404 | 步骤 1（此时 viewer 也为空）→ 404，不计桶不审计 | ✅ |
| L181-190 无 token/错 token → 401；正确 → 200；`x-admin-token` → 200 | 步骤 4 → 401 ×2（审计多 2 行，该测试不断言审计数）；步骤 5 → 200 | ✅ |
| L270-297 purge 后 `audits.length === 1` | 该测试无失败登录，仅 `admin_purge` 一行 | ✅ |
| L308-322 export 后 `audits.length === 1` | 同上 | ✅ |
| L319-321 `POST /api/admin/stats` → 405 | 路由层 405 判定在 `requireAdmin` 之前（不变） | ✅ |

**路由内顺序**（管理端点统一）：`method 校验(405)` → `adminAuth.requireAdmin(req,res,role)`（404/429/401）→ `gate(limiters.read)`（429）→ 业务。

### 3.3 `createLogger({ format = 'text', level = 'info', out = console, now = Date.now })`

```js
// 返回 { format, level, debug, info, warn, error, log, enabled(level) }
// 每个方法签名兼容三种调用：
//   logger.info('http.access', { method, path, status, ms, rid })   ← 推荐结构化
//   logger.info({ event: 'agent_crisis', reasons })                   ← agent service 现有 safeLog(logger,'warn',record) 走这里
//   logger.info('自由文本', ...args)                                   ← 兼容旧调用（event='app.log'）
recordFromArgs(level, args):
  if (typeof args[0] === 'object' && args[0] !== null) → { ...args[0], level, event: args[0].event ?? 'app.log' }
  else if (args.length >= 2 && typeof args[1] === 'object') → { level, event: String(args[0]), ...args[1] }
  else → { level, event: 'app.log', msg: args.map(String).join(' ') }
emit(level, record):
  if (!enabled(level)) return
  record.ts = new Date(now()).toISOString(); if (record.rid === undefined) record.rid = null
  const line = format === 'json' ? formatJson(record) : formatText(record)
  const target = level === 'error' || level === 'warn' ? out.error ?? out.warn ?? out.log : (out.info ?? out.log)
  // text 模式沿用 console 习惯：info/debug→out.info，warn→out.warn，error→out.error（任一缺失则退 out.log）
```

**事件 schema 表**（`event` → 专属字段；公共字段 `ts, level, event, msg, rid`）：

| event | level | 专属字段 | 写入点 |
|---|---|---|---|
| `server.start` | info | `url, mode, version, nodeEnv` | `index.mjs` 横幅后 |
| `server.stop` | info | `signal, ms` | `index.mjs` shutdown |
| `db.migrate` | info | `from, to` | `db.mjs#migrate` |
| `db.legacy_import` / `db.legacy_import_skipped` | info / warn | `imported, skipped` / `reasons[]` | `db.mjs#importLegacyScrolls` |
| `config.warn` / `config.error` | warn / error | `code, message` | `createApp` 调 `assertProductionConfig` 后 |
| `http.access` | info（`/api/health`、`/api/metrics` 为 debug） | `method, path(不含 query), status, ms, bucket?` | `app.mjs` finish 钩子 |
| `http.error` | status<500 → warn；≥500 → error | `status, code, stack?(仅 5xx 未知异常)` | `app.mjs` finish 钩子（`res.__errorCode/__errorStack`） |
| `ratelimit.blocked` | warn | `bucket, retryAfterSec` | `app.mjs#rateLimited`、`routes-v2#gate`、`adminAuth` |
| `admin.auth_failed` | warn | `ipHashPrefix(8 hex)` | `adminAuth#noteFailure` |
| `admin.action` | info | `action, target` | `adminAuth#audit` |
| `safety.event` | info | `source('report'\|'agent'), reasons[], reportId\|null` | `routes-v2#createReport/agentChat` |
| `agent.load_failed` / `agent.init_failed` / `agent.invalid_export` / `agent.fallback` | warn | `reason(≤200 字符，枚举或 error.message 截断)` | `agent-bridge.mjs` |
| `app.log` | 同调用级别 | `msg` | 兼容兜底 |

**样例行**：

```text
[ink-museum] GET /api/reports 400 3ms rid=7f3a2c9e-1b2c-4d5e-8f90-a1b2c3d4e5f6
[ink-museum] http error status=400 code=invalid_client_id rid=7f3a2c9e-1b2c-4d5e-8f90-a1b2c3d4e5f6
[ink-museum] ratelimit blocked bucket=read retryAfter=12s rid=...
[ink-museum] admin auth failed ipHashPrefix=3f9a1c2b rid=...
[ink-museum] admin action=admin_purge target=before=2021-01-01T00:00:00.000Z;deleted=1 rid=...
[ink-museum] safety event source=report reasons=phq9_item9 rid=...
[ink-museum] config warn dev_pepper: CLIENT_HASH_PEPPER 未配置，正在使用内置开发盐
[ink-museum] SQLite 迁移完成：user_version 0 → 1
[ink-museum] http error status=500 code=internal_error rid=...
    at handler (server/app.mjs:123:45) ...                          ← text 模式 5xx 附堆栈（缩进） 
```

```json
{"ts":"2026-12-02T10:00:00.123Z","level":"info","event":"http.access","msg":"GET /api/reports 400 3ms","rid":"7f3a2c9e-1b2c-4d5e-8f90-a1b2c3d4e5f6","method":"GET","path":"/api/reports","status":400,"ms":3}
{"ts":"2026-12-02T10:00:00.124Z","level":"warn","event":"http.error","msg":"http error status=400 code=invalid_client_id","rid":"7f3a2c9e-1b2c-4d5e-8f90-a1b2c3d4e5f6","status":400,"code":"invalid_client_id"}
{"ts":"2026-12-02T10:00:00.125Z","level":"error","event":"http.error","msg":"http error status=500 code=internal_error","rid":"0a1b...","status":500,"code":"internal_error","stack":"Error: x\n    at handler (...)"}
{"ts":"2026-12-02T10:00:00.126Z","level":"warn","event":"ratelimit.blocked","msg":"ratelimit blocked bucket=adminAuth retryAfter=300s","rid":"0a1b...","bucket":"adminAuth","retryAfterSec":300}
```

**格式细节**：`formatJson` 键顺序固定 `ts, level, event, msg, rid`，其余键按字母序；`msgFor(record)` 按事件生成 `msg`（见样例）；JSON 一行、无换行（`stack` 内 `\n` 由 `JSON.stringify` 转义）。**绝不**写入：body、clientId 原文、note、对话内容、令牌、IP 原文、query string（`path` 取 `url.pathname`）。

**首行纯文本切换机制（`index.mjs`）**：

```
function createDeferredSink(target = console) {
  const queue = []; let released = false;
  const push = (level, args) => released ? target[level](...args) : queue.push([level, args]);
  const sink = { log: (...a)=>push('log',a), info: (...a)=>push('info',a), warn: (...a)=>push('warn',a), error: (...a)=>push('error',a) };
  sink.release = () => { released = true; for (const [level, args] of queue) target[level](...args); queue.length = 0; };
  return sink;
}
main():
  const sink = createDeferredSink(console);
  const app = await startServer({ env, argv, logger: sink });     // createApp 内部用 createLogger 包一层，format 由 env 决定
  … 横幅（含新行「配置     production · 警告 N 条」）一次性 process.stdout.write …
  sink.release();                                                   // 此后才是 JSON/text 结构化行（config.warn / db.migrate / server.start）
```

- `assertProductionConfig` 的警告数 `N` 从 `app.configWarnings.length` 读取（`createApp` 返回值新增 `configWarnings`）。
- `createApp()` 直接被测试调用时没有横幅，logger 立即输出到 sink（测试断言不受影响）。

### 3.4 `assertProductionConfig(config)` → `{ ok, errors, warnings, env }`

```js
// config.mjs
export class ConfigError extends Error { constructor(results) { super(results.errors.map(e=>e.message).join('；')); this.name='ConfigError'; this.code='invalid_config'; this.exitCode=1; this.results=results; } }
const PROD_ONLY = true;  // 标记「仅 production 为 error」
export function assertProductionConfig(config, { now = Date.now } = {}) {
  const errors = [], warnings = [];
  const prod = config.isProduction === true;
  const add = (prodOnly, code, env, message) => (prod || !prodOnly ? errors : warnings).push({ code, env, message });
  // 注意：非 production 时 prodOnly 项进 warnings；非 prodOnly 项（目前只有 admin_token_missing 等纯警告）始终进 warnings
  const warn = (code, env, message) => warnings.push({ code, env, message });
  if (config.clientHashPepperIsDev) add(true, 'client_hash_pepper_dev', 'CLIENT_HASH_PEPPER', 'CLIENT_HASH_PEPPER 未配置，正在使用内置开发盐（production 禁止）');
  if (!config.rateLimitEnabled)       add(true, 'rate_limit_off', 'RATE_LIMIT', 'RATE_LIMIT=off：限流已关闭（production 禁止）');
  if (config.adminToken && config.adminToken.length < 32)           add(true, 'admin_token_short', 'ADMIN_TOKEN', 'ADMIN_TOKEN 长度 < 32');
  if (config.adminViewerToken && config.adminViewerToken.length < 32) add(true, 'admin_viewer_token_short', 'ADMIN_VIEWER_TOKEN', 'ADMIN_VIEWER_TOKEN 长度 < 32');
  if (config.adminToken && config.adminViewerToken && config.adminToken === config.adminViewerToken) add(true, 'admin_tokens_identical', 'ADMIN_VIEWER_TOKEN', 'ADMIN_TOKEN 与 ADMIN_VIEWER_TOKEN 不得相同');
  if (!config.adminToken) warn('admin_token_missing', 'ADMIN_TOKEN', '管理端未启用（ADMIN_TOKEN 为空 → 管理端写接口 404）');
  else if (!config.adminViewerToken) warn('admin_viewer_missing', 'ADMIN_VIEWER_TOKEN', '只读令牌未配置（ADMIN_VIEWER_TOKEN 为空 → 仅有 admin 令牌可读）');
  if (!config.adminToken && config.adminViewerToken) warn('admin_write_missing', 'ADMIN_TOKEN', '仅配置了只读令牌：导出/清理端点返回 404');
  if ((config.host === '0.0.0.0' || config.host === '::') && !config.trustProxy) warn('public_host_without_trust_proxy', 'TRUST_PROXY', 'HOST 对外开放但 TRUST_PROXY=0：限流将按直连 IP 聚合');
  return { ok: errors.length === 0, errors, warnings, env: config.nodeEnv || 'development' };
}
```

| 检查项 | code | production | 非 production |
|---|---|---|---|
| dev pepper | `client_hash_pepper_dev` | error | warn |
| 限流关闭 | `rate_limit_off` | error | warn |
| `ADMIN_TOKEN` 已设且 < 32 | `admin_token_short` | error | warn |
| `ADMIN_VIEWER_TOKEN` 已设且 < 32（**架构师补充**，与 admin 对称） | `admin_viewer_token_short` | error | warn |
| 两令牌相同 | `admin_tokens_identical` | error | warn |
| `ADMIN_TOKEN` 为空 | `admin_token_missing` | warn | warn |
| 只配 admin / 只配 viewer | `admin_viewer_missing` / `admin_write_missing` | warn | warn |
| `HOST=0.0.0.0/::` 且 `TRUST_PROXY=0` | `public_host_without_trust_proxy` | warn | warn |

`createApp()`：`const check = assertProductionConfig(config, { now }); for (w of check.warnings) log.warn({event:'config.warn', ...w}); if (!check.ok) { for (e of check.errors) log.error({event:'config.error', ...e}); throw new ConfigError(check); }` —— 位于 `openStore` 之前，失败时**不创建** `museum.db`（但 `log` 需先于检查创建，`createLogger` 无副作用）。

> Docker 交互：镜像 `ENV NODE_ENV=production`；compose `env_file: ../.env (optional)`。无 `.env` 或 `CLIENT_HASH_PEPPER=` 空 → `readString` 回落 dev pepper → error → 退出码 1（**预期行为**）。compose 头部注释与 `DEPLOY.md` 明示「必须提供 CLIENT_HASH_PEPPER」。`.env.example` 的 `ADMIN_TOKEN=` 空值 → 仅警告，容器正常启动。

### 3.5 `/api/health` 浅检 / 深检

```js
// app.mjs
function handleHealth(req, res, url) {
  const ping = store.ping();                                   // { ok:true, ms } | { ok:false, reason }
  if (!ping.ok) {
    log.error({ event:'health.db_fail', reason: ping.reason, rid: req.requestId });
    return sendJson(req, res, 503, { ok:false, version: contentVersion, serverVersion: SERVER_VERSION, db:'sqlite', checks:{ db:'fail' },
                                      error:{ code:'db_unavailable', message:'数据库暂不可用' }, time: createdAtNow() });
  }
  const wantDeep = url.searchParams.get('deep') === '1';
  const uptimeSec = Math.floor((Date.now() - startedAtMs) / 1000);
  const base = { ok:true, version: contentVersion, mode:'server', serverVersion: SERVER_VERSION, contentVersion, db:'sqlite',
                 features:{ static:!config.noStatic, rateLimit:config.rateLimitEnabled, reports:true, agent:true, llm:agentBridge.llmEnabled,
                            admin: adminAuth.rolesConfigured().admin || adminAuth.rolesConfigured().viewer,
                            adminRoles: adminAuth.rolesConfiguredList(),   // [] | ['viewer'] | ['admin','viewer']
                            metrics:true, consentVersion: config.consentVersion },
                 uptimeSec, checks:{ db:'ok' }, time: createdAtNow() };
  if (!wantDeep) return sendJson(req, res, 200, base);
  const role = adminAuth.checkDeep(req);                        // 'admin'|'viewer'|null；null 时已计失败桶/日志（不改状态码）
  if (role === null) { res.setHeader('X-Health-Depth','shallow'); return sendJson(req, res, 200, { ...base, deep:false }); }
  res.setHeader('X-Health-Depth','deep');
  return sendJson(req, res, 200, { ...base, deep:true, role,
    checks:{ db:'ok', disk: diskWritable() ? 'ok' : 'fail' },   // 写删 1 字节 DATA_DIR/.health-probe-<pid>
    dbStats: store.dbStats(),                                   // { sizeBytes, walBytes, reports, scrolls, safetyEvents }（仅数值）
    memory: { rssBytes, heapUsedBytes, heapTotalBytes, externalBytes },
    config: { rateLimit: config.rateLimitEnabled, trustProxy: config.trustProxy, adminEnabled, logFormat: config.logFormat } });
}
```

- **浅检字段**：原 7 字段（`ok/version/mode/serverVersion/contentVersion/db/features.time`）原样保留 + `uptimeSec` + `checks.db='ok'`；`features` 新增 `adminRoles/metrics/consentVersion`。`db` 仍是字符串 `'sqlite'`（`v2.mjs:1144` E2E 依赖）。
- **深检 `dbStats` 键名**：PRD 写作 `db:{sizeBytes,...}`，与现有 `db:'sqlite'` 冲突，改用 `dbStats`（§8 #4）。
- **503 条件**：仅 `store.ping()` 抛错/返回失败（含 DB 句柄已关闭、文件损坏、`SQLITE_BUSY` 超过 `busy_timeout=5000`）。PRD 的「2s 超时」在 `node:sqlite` 同步 API 下不可强制，实际上界由 `busy_timeout` 决定（§8 #5）。
- **`adminAuth.checkDeep(req)`**：无凭证 → `null`（不计桶）；凭证匹配任一令牌 → 角色；凭证错 → `noteFailure(req)` 后 `null`。
- 深检响应文本不得含 `ADMIN`/`PEPPER`/`LLM_API` 子串：`config` 块只放布尔/枚举值。
- Docker `HEALTHCHECK`（`r.ok`）与 nginx `location = /api/health` 不变：503 → unhealthy。

### 3.6 `/api/metrics`（R-11）

```js
// server/metrics.mjs
export function createMetrics({ windowMs = 10*60*1000, capacity = 1024, now = Date.now } = {})
  → { recordHttp({ status, ms }), recordRateLimit(bucket), recordAdminAuthFailure(),
      snapshot({ uptimeSec, dbStats, safetyEventsTotal, now }) }
snapshot 形状：
{ time, uptimeSec,
  http: { requests, byStatus: { '2xx':n,'4xx':n,'5xx':n }, latencyMs: { p50, p95, max } },   // p50/p95/max 为整数 ms；无样本时为 0
  rateLimit: { blockedByBucket: { read:n, save:n, report:n, agent:n, adminAuth:n } },
  admin: { authFailed },
  safety: { eventsTotal },
  dbStats, memory }
```

- 环形缓冲：`Array(capacity)` + 写指针；`snapshot` 时过滤 `ts ≥ now-windowMs`，对 `ms` 排序取分位（`ceil(q*n)-1`）。
- 记录点：`app.mjs` finish 钩子（排除 `/api/health`、`/api/metrics`）；`rateLimited()`/`gate()`/`noteFailure()` 分别 `recordRateLimit`/`recordAdminAuthFailure`。
- 路由：`routes-admin.mjs` → `adminAuth.requireAdmin(req,res,'viewer')` → **不走读桶**（PRD：豁免限流）→ `sendJson(200, metrics.snapshot({...}))`。访问日志 debug 级。

### 3.7 前端接口

#### `js/api.js`

```js
export function makeRequestId()            // 'im-' + 8 hex + '-' + Date.now().toString(36)   → 满足服务端 /^[A-Za-z0-9._:-]{8,128}$/
// fetchJson(url, options, timeoutMs) → { response, data, rid }
//   - 每次请求在 opts.headers 注入 'X-Request-Id': rid（若调用方未提供）
//   - rid = response.headers.get('x-request-id') || 生成值
export function mapHttpError(status, data, rid, retryAfterSec)
//   status 429            → CONTENT.errors.rateLimited.replace('{sec}', retryAfterSec || '几')
//   status 413            → CONTENT.errors.payloadTooLarge
//   status >= 500         → CONTENT.errors.server.replace('{rid}', rid || '')
//   status 0 / null(网络) → CONTENT.errors.network
//   其他                  → null（调用方沿用各自默认文案，如 SCREENING_UI.saveFailed）
export async function saveReportRemote(input)   // 成功 { id, stored, report }；失败 { id:null, stored:false, report:null, error:{ status, code, rid, retryAfterSec, network } }
                                                // 成功路径若 api.health.features.consentVersion 存在 → body.consent.version = 该值（R-16(d) 门控）
export async function getRemoteSummary()        // GET api/clients/me → { reports, scrolls, safetyEvents } | null
export async function exportRemoteData(format)  // GET api/clients/me/export?format= → 下载附件（Content-Disposition 文件名）；返回 { ok:true, filename } | { ok:false, error }
export async function deleteRemoteData()        // { ok:true, deleted } | { ok:false, error } | { ok:false, error:{ code:'local-mode' } }
```

#### `js/diag.js`

```js
export const DIAG_KEY = 'ink-museum.diag.v1';
export const DIAG_MAX = 20;
export function summarizeUa(ua)                 // { os:'ios'|'android'|'mac'|'win'|'linux'|'linux*', browser:'safari'|'chrome'|'firefox'|'edge'|'' }
export function recordDiag(entry, storage)      // 环形：读 → unshift → slice(0, 20) → 写；字段白名单 { t, type:'error'|'rejection', message(前 200 字), step, version, rid:null, ua }；**不含**任何用户内容
export function readDiagnostics(storage)        // 解析失败 → []
export function diagnosticsText(storage, meta)  // JSON.stringify({ app:'ink-museum', version, generatedAt, entries }, null, 2)
export function installDiagnostics({ storage, version, getStep, userAgent, now })  // window.addEventListener('error' / 'unhandledrejection') → recordDiag + toast(CONTENT.errors.unexpected)（5s 节流）；
                                                                                      // **不调用 preventDefault，不调用 console.error**（浏览器默认控制台输出保留，E2E 仍能抓到真实异常）
export async function copyText(text)            // navigator.clipboard.writeText → 失败退回 textarea + execCommand('copy')；返回 boolean
```

#### `js/confirm.js` 删除确认浮层组件

```js
export function openConfirmDialog({
  title,                    // '删除云端数据'
  lead,                     // '将删除这台设备对应匿名编号下的：'
  counts,                   // { reports, scrolls, safetyEvents } | null → 用 CONTENT.settings.cloudCounts 三段拼接
  body,                     // 不可恢复说明
  confirmLabel, cancelLabel, retryLabel,
  onConfirm,                // () => Promise<{ ok:true } | { ok:false, error:{ rid } }>
  failedTemplate,           // '没删成。请稍后再试，或联系我们（编号 {rid}）。'
  onDone,                   // 成功后回调（toast / 刷新计数）
  theme                     // 复用调用方的主题函数（settings/history 各自传入），保证纸色/朱砂一致
}) → wrapper | null
// DOM：.overlay > .overlay-panel.confirm-panel > h2.confirm-title / p.confirm-lead / p.confirm-counts[data-counts] / p.confirm-body /
//      p.confirm-error[role=alert][hidden] / .confirm-actions > button.btn.confirm-cancel + button.btn--primary.confirm-ok
// 行为：Esc = ui.js 默认关顶层浮层；wrapper click 且 target===wrapper → cancel；确认中 confirm-ok disabled + aria-busy；
//      失败 → 显示 confirm-error（含 rid）、confirm-ok 文案改为 retryLabel、不关闭；成功 → closeOverlay(wrapper) → onDone()
```

#### `ctx` 新增 / 变更方法签名（`js/main.js`）

| 方法 | 签名 | 说明 |
|---|---|---|
| `ctx.getRemoteSummary()` | `() => Promise<{reports,scrolls,safetyEvents}\|null>` | 设置页 / 记录页进入时拉取 |
| `ctx.exportRemoteData(format)` | `(format:'json'\|'csv') => Promise<{ok,filename?}\|{ok:false,error?}>` | 导出云端数据 |
| `ctx.exportLocalData()` | `() => Promise<{ok:true}>` | 本机报告 + 画卷 → `buildLocalExportBundle` → `downloadJson` |
| `ctx.deleteServerData()` | `() => Promise<{ok:true,deleted}\|{ok:false,error}>` | **契约变更**（原返回 `result.data\|null`） |
| `ctx.openAbout()` | `() => void` | 关当前浮层 → `goRoute('about')`（480ms 后，与现有路由切换节奏一致） |
| `ctx.currentStep()` | `() => string` | 诊断用：`journey.getStep()` |
| `ctx.copyDiagnostics()` | `() => Promise<boolean>` | 设置页「复制诊断信息」 |
| `ctx.saveReport(report, payload, consent)` | 返回 `{ok:true,id,stored}` **或** `{ok:false,error}`（原返回 `null`） | 透传 `saveReportRemote` 的 `error` |

---

## 4. 程序调用流程

### 4.1 请求全链路（rid 生成 → 限流 → 路由 → logger → 响应）

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant S as http server (app.mjs)
  participant Sec as security.mjs
  participant RL as ratelimit (read/report/…)
  participant V2 as routes-v2 / routes-admin
  participant ST as store.mjs
  participant L as logger (createLogger)
  participant M as metrics.mjs
  participant Sink as out (console / 测试 sink / 缓冲 sink)

  C->>S: POST /api/reports (X-Request-Id?)
  S->>Sec: applySecurityHeaders(res, cspReportUri)
  S->>S: requestId = readRequestId(req) → 合法则回显，否则 UUID
  S->>S: res.setHeader('X-Request-Id', rid); startedAt = Date.now()
  S->>S: res.on('finish', onFinish)
  S->>RL: limiters.report.consume(ip)
  alt 超限
    S->>Sink: log.warn({event:'ratelimit.blocked', bucket:'report', rid, retryAfterSec})
    S->>M: recordRateLimit('report')
    S-->>C: 429 {error:{code:'rate_limited'}} + Retry-After（res.__errorCode='rate_limited', res.__bucket='report'）
  else 放行
    S->>V2: handle(req,res,url,method)
    V2->>ST: saveReport / insertSafetyEvent
    alt 命中安全标记
      V2->>Sink: log.info({event:'safety.event', source:'report', reasons, reportId, rid})
    end
    V2-->>S: 201 JSON
    S-->>C: 201 + X-Request-Id
  end
  Note over S: 'finish' 事件
  S->>Sink: log.info/debug({event:'http.access', method, path, status, ms, bucket?, rid})
  S->>M: metrics.recordHttp({status, ms})（/api/health 与 /api/metrics 除外）
  alt status ≥ 400
    S->>Sink: log.warn/error({event:'http.error', status, code:res.__errorCode, stack?:res.__errorStack, rid})
  end
  Sink-- Sink: text → out.info/warn/error(行)；json → out.*(JSON 一行)
```

### 4.2 管理鉴权（角色 + 失败桶 + 审计）

```mermaid
sequenceDiagram
  autonumber
  participant O as 运营者 (curl / admin UI)
  participant S as app.mjs
  participant A as admin-auth.mjs
  participant RL as limiters.adminAuth (peek/consume)
  participant ST as store.mjs
  participant L as logger
  participant M as metrics

  O->>S: GET /api/admin/audit (Authorization: Bearer <token>)
  S->>S: rid / finish 钩子
  S->>A: routes-admin.handle → requireAdmin(req, res, 'viewer')
  A->>A: rolesConfigured()
  alt 未配置任何令牌 / role=admin 且无 ADMIN_TOKEN
    A-->>S: throw 404 not_found（不计桶、不审计）
  else
    A->>RL: peek(ip)
    alt 桶满（10 次/15min 失败）
      A->>L: warn ratelimit.blocked{bucket:'adminAuth', rid, retryAfterSec}
      A->>M: recordRateLimit('adminAuth')
      A-->>S: throw 429 rate_limited + Retry-After
    else
      A->>A: readAdminCredential → safeEqual(adminToken) ? 'admin' : safeEqual(viewerToken) ? 'viewer' : null
      alt matched===null 或 role 不满足
        A->>RL: consume(ip)
        A->>L: warn admin.auth_failed{rid, ipHashPrefix}
        A->>M: recordAdminAuthFailure()
        opt ADMIN_TOKEN 已配置
          A->>ST: insertAudit({action:'admin_auth_failed', target:null, ipHash})
        end
        A-->>S: throw 401 unauthorized
      else matched
        A->>S: res.setHeader('X-Admin-Role', matched); return matched
        S->>RL: gate(limiters.read)
        S->>ST: listAuditPage({ limit, offset, action })
        S-->>O: 200 { items:[{id,createdAt,action,target,ipHashPrefix}], total, nextCursor }
      end
    end
  end
```

### 4.3 删除云端数据（前端浮层 → API → 结果反馈 → 失败重试）

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant ST as settings.js
  participant CF as confirm.js
  participant CTX as main.js ctx
  participant API as api.js
  participant SV as server (routes-v2)
  participant DB as store.deleteClientData

  U->>ST: 打开设置（server 模式）
  ST->>CTX: getRemoteSummary()
  CTX->>API: GET api/clients/me (X-Client-Id, X-Request-Id)
  API->>SV: GET /api/clients/me
  SV-->>API: 200 {reports:2, scrolls:1, safetyEvents:1}
  API-->>ST: 云端块「云端（已连接）：报告 2 份 · 画卷 1 幅」（失败 → 「暂不可见 [再试一次]」）
  U->>ST: 点「删除云端数据」
  ST->>CF: openConfirmDialog({ counts, onConfirm: () => ctx.deleteServerData(), ... })
  CF-->>U: 浮层（Esc/遮罩=取消）
  U->>CF: 「确认删除」
  CF->>CTX: onConfirm()
  CTX->>API: deleteRemoteData()
  API->>SV: DELETE /api/clients/me
  SV->>DB: 事务删 safety_events → reports → scrolls；删图片文件
  alt 成功
    SV-->>API: 200 {deleted:{reports:2,scrolls:1,safetyEvents:1}}
    API-->>CF: { ok:true, deleted }
    CF->>CF: closeOverlay(wrapper)
    CF->>ST: onDone() → toast「云端数据已删除。」→ render()（计数 0）
  else 失败（5xx / 429 / 断网）
    SV-->>API: 5xx {error:{code}} + X-Request-Id
    API-->>CF: { ok:false, error:{ status, code, rid, retryAfterSec } }
    CF-->>U: 行内「没删成。请稍后再试，或联系我们（编号 <rid>）。」+ 按钮「再试一次」；浮层不关
    U->>CF: 再试一次 → 回到 step 9
  end
```

---

## 5. 任务列表（给工程师寇豆码，按实现顺序）

通用要求：每个任务完成后 `npm test` 必须 **全部绿**，且旧测试断言未改（§8 #1 获批的 `static.test.mjs:45` 除外）。新测试全部零外网、临时 `DATA_DIR`、端口 0。禁止触碰 `content/instruments.js`、`js/assessment/*`、`content/safety.js#crisisKeywords`。

### 批次 A · 后端基础（logger → config fail-fast → health）

#### T01 · 结构化日志 logger + 全链路注入（R-02）　依赖：无　P0

**涉及文件**：`server/logger.mjs`（新）、`server/http-util.mjs`、`server/app.mjs`、`server/routes-v2.mjs`（仅日志相关行：L126 `void logger`、`gate()`、`createReport`/`agentChat` 的安全事件）、`server/store.mjs`（透传）、`server/db.mjs`（L139、L333-334）、`server/agent-bridge.mjs`（4 处 warn）、`server/ratelimit.mjs`（返回值加 `name`）、`server/index.mjs`（缓冲 sink + `server.start/stop`）、`server/config.mjs`（仅 `LOG_FORMAT/LOG_LEVEL/nodeEnv/logFormat` 四项，其余留给 T02）、`server/tests/helpers.mjs`（`createJsonCapturingLogger`）。

**实现要点**：
1. `createLogger` 按 §3.3；`recordFromArgs` 三态兼容；`msgFor` 事件表；text 行前缀 `[ink-museum] `，`http.access` 文本**逐字**等于现有格式 `${method} ${path} ${status} ${ms}ms rid=${rid}`。
2. `createApp`：`const log = createLogger({ format: config.logFormat, level: config.logLevel, out: logger })`；把原先传 `logger` 的 6 处全部改传 `log`；`createApp` 返回值加 `log`。
3. finish 钩子：全路径 `http.access`（`/api/health`、`/api/metrics` → `debug`）；`status ≥ 400` → `http.error`（code 取 `res.__errorCode ?? 'unknown'`；5xx 带 `res.__errorStack`）；`ratelimit.blocked` 在产生 429 的三处记录（`rateLimited()`、`gate()`、T04 的 adminAuth）。
4. `sendError`：`res.__errorCode = code`；`sendUnknownError`：`res.__errorStack = detail`，仅 `headersSent` 分支直接 `log.error({event:'http.error', status:500, code:'internal_error', stack, rid: req?.requestId})`。
5. `createRateLimiter` 返回 `{ name, size, consume, reset }`；`rateLimited(req,res,gate)` 记 `res.__bucket = gate.name ?? '?'`。`gate()` 在 routes-v2 同理（`limiter.name`）。
6. `index.mjs`：`createDeferredSink` + 横幅后 `release()`；横幅**不改**现有 12 行文本；`shutdown` 结束前 `log.info({event:'server.stop', signal})`。
7. 配置：`LOG_FORMAT` ∈ `json|text`（非法 → `resolveConfig` 抛错 `LOG_FORMAT 只能是 json|text`）；`LOG_LEVEL` ∈ `debug|info|warn|error`；`config.nodeEnv = readString(env.NODE_ENV, 'development')`；`config.logFormat = LOG_FORMAT || (nodeEnv==='production' ? 'json' : 'text')`。

**新增测试**（≥ 8，分两文件）：
- `server/tests/logger.test.mjs`（纯函数 ≥ 5）：① `formatText` 对 `http.access` 输出含 `GET /api/reports 400 3ms rid=`；② `formatJson` 可 `JSON.parse` 且键含 `ts/level/event/msg/rid`；③ `recordFromArgs` 三种调用形态归一；④ `LOG_LEVEL=warn` 时 `info` 不输出、`warn` 输出；⑤ 对象参数（agent `safeLog` 形态）被当作结构化记录。
- `server/tests/v2-logging.test.mjs`（集成 ≥ 4）：① `LOG_FORMAT=json` + `POST /api/reports` 无 `X-Client-Id` → stdout(sink) 中恰有 `http.access{400}` 与 `http.error{400, code:'invalid_client_id'}` 两行 JSON、`rid` 相同、不含请求体字段；② 429（`REPORT_LIMIT_MAX=1`）→ `ratelimit.blocked{bucket:'report'}`；③ 用 `agentService` 注入抛异常的 chat？——改为 `store.saveReport` 桩抛错难做，用 `app.store.close()` 后 `POST /api/reports` → 500，响应体无 `stack`，日志 `http.error{status:500}` 含 `stack` 与 `rid`；④ 连续 10 次 `GET /api/health` → info 级无 `http.access`（debug 级有）；⑤ text 格式 `GET /js/...` 静态路径有 access 行（覆盖「含静态」）。

**验收**：PRD R-02 五条 Given/When/Then 全部满足；`v2-security.test.mjs:73-99` 不改通过；`entry.test.mjs` 两项不改通过（首行仍为 `listening on`）。

#### T02 · 生产配置自检 fail-fast（R-01）　依赖：T01　P0

**涉及文件**：`server/config.mjs`（`assertProductionConfig`、`ConfigError`、新 env）、`server/app.mjs`（`createApp` 开头调用；返回 `configWarnings`）、`server/index.mjs`（横幅新增「配置」行）、`.env.example`、`server/tests/helpers.mjs`（`startProductionCli`）。

**实现要点**：按 §3.4；`CONFIG_OVERRIDE_KEYS` 加 `adminViewerToken/logFormat/logLevel/nodeEnv/cspReportUri`，`LIMIT_KEYS` 加 `adminAuthLimit`（`overrides.limits.adminAuth`）；`adminAuthLimit` 默认 `{ max: 10, windowMs: 900000 }`，env `ADMIN_AUTH_LIMIT_MAX/ADMIN_AUTH_LIMIT_WINDOW_MS`；`config.isProduction`；`config.adminEnabled`。横幅新行放在「管理端」行之后：`  配置     ${env} · 警告 ${N} 条${N ? '（见下方日志）' : ''}`。

**新增测试** `server/tests/config-production.test.mjs`（≥ 6）：① `assertProductionConfig(resolveConfig({env:{NODE_ENV:'production'}}))` → `ok:false`，errors 含 `client_hash_pepper_dev`，message 含 `CLIENT_HASH_PEPPER`；② production + 合法 pepper + `RATE_LIMIT=off` → `rate_limit_off`；③ production + `ADMIN_TOKEN` 31 字符 → `admin_token_short`；④ production + 两令牌相同 → `admin_tokens_identical`；⑤ 非 production + dev pepper → `ok:true` 且 warnings 含 `client_hash_pepper_dev`（`entry.test` 风格 spawn：`stdout` 含「开发盐」且含 `listening on`）；⑥ **spawn** `NODE_ENV=production` 无 pepper → 子进程退出码 1、stderr 含 `CLIENT_HASH_PEPPER`、临时目录内**无** `museum.db`；⑦ **spawn** production + 合法 pepper + 空 `ADMIN_TOKEN` → stdout 含「管理端未启用」且 `listening on`。

**验收**：PRD R-01 四条 Given 全满足；`config.test.mjs`/`entry.test.mjs` 不改通过；`docker compose` 无 `.env` 启动 → 退出码 1（预期，写入 DEPLOY 由 T16 完成）。

#### T03 · `/api/health` 浅检 / 深检 / 503（R-03 + Q9）　依赖：T01、T02　P0

**涉及文件**：`server/store.mjs`（`ping`、`dbStats`）、`server/app.mjs`（`handleHealth`、`diskWritable`、`startedAtMs`）、`server/admin-auth.mjs`（**本任务先创建该文件的最小版本**：`createAdminAuth` 的 `rolesConfigured/checkDeep/noteFailure`；T04 补全 `requireAdmin/adminState/audit`）、`server/routes-v2.mjs`（暂不改）。

**实现要点**：按 §3.5。`features.consentVersion` 字段供 R-16(d) 前端门控。`diskWritable()`：`fsp.writeFileSync(path.join(config.dataDir, `.health-probe-${pid}`), '1')` 后 `rmSync`，同步、异常 → false。

**新增测试** `server/tests/v2-health.test.mjs`（≥ 4）：① 浅检：原 7 字段值不变 + `uptimeSec` 为整数 + `checks.db==='ok'`；② `app.store.close()` 后 `GET /api/health` → 503、`ok:false`、`error.code==='db_unavailable'`、`checks.db==='fail'`；③ `?deep=1` 无令牌 → 200、`deep:false`、`X-Health-Depth: shallow`、无 `dbStats`；④ 配置 admin+viewer 令牌，带 viewer 令牌 `?deep=1` → `deep:true`、`role:'viewer'`、`dbStats.reports` 为数字、`config.rateLimit` 布尔，且文本不含 `ADMIN`/`PEPPER`/`LLM_API`；⑤ `?deep=1` 带错误令牌 12 次 → 全部 200 浅检，且 `admin_auth_failed` 审计行 = 10（之后桶满不再审计、有 `ratelimit.blocked` 日志）。

**验收**：PRD R-03 四条 Given 满足；`api.test.mjs` health 断言不改通过；Docker `HEALTHCHECK` 不改（T15 验证容器 60s 内 healthy）。

### 批次 B · 管理端（鉴权 → 只读查询 → metrics）

#### T04 · 管理鉴权加固与角色分级（R-04 + Q1）　依赖：T01　P0

**涉及文件**：`server/admin-auth.mjs`（补全）、`server/routes-v2.mjs`（删 `safeEqual/readAdminCredential/adminState/requireAdmin/audit`，改调 `adminAuth.*`；`createV2Routes` 加 `adminAuth, metrics` 参数）、`server/app.mjs`（`limiters.adminAuth` 创建、注入）、`server/config.mjs`（`ADMIN_VIEWER_TOKEN` 已在 T02 加入）、`docs/API.md §8`（T16 统一写，此处只改代码注释）。

**实现要点**：按 §3.2；`limiters.adminAuth = config.rateLimitEnabled ? createRateLimiter({...config.adminAuthLimit, name:'adminAuth'}) : createNoopLimiter('adminAuth')`（noop 的 `peek` 永远 allowed）。`requireAdmin` 的 `res` 参数必传（所有调用点同步改）。`X-Admin-Role` 在抛 401/429 前不设置。

**新增测试** `server/tests/v2-admin-auth.test.mjs`（≥ 8）：① 仅 viewer：`/api/admin/stats` 带 viewer → 200 + `X-Admin-Role: viewer`；`/api/admin/export?format=csv` 带 viewer → 404 `not_found`；② 双令牌：`purge` 带 viewer → 401；带 admin → 200 + `X-Admin-Role: admin`；③ 同 IP 10 次错令牌后第 11 次 → 429 + `Retry-After ≥ 1` + `X-Admin-Role` 缺失；`listAudit` 恰 10 条 `admin_auth_failed`，`target===null`，无令牌明文；④ 未配置令牌：任意 `/api/admin/*` → 404，`listAudit()` 为空，`limiters.adminAuth.size===0`；⑤ 成功登录不计桶（成功 20 次后仍 200）；⑥ 只配 viewer 时错令牌 → 401 但**不写审计**（`ADMIN_TOKEN` 为空）；⑦ `/api/reports/:id/export` 带 viewer 令牌 → 401；⑧ `ADMIN_TOKEN` 配置下无令牌 → 401（与旧测试一致）且计入失败桶。

**验收**：PRD R-04 四条 Given；`v2-export-admin.test.mjs` 16 项、`v2-security.test.mjs` 不改通过。

#### T05 · 管理端只读查询（R-05）　依赖：T04　P0

**涉及文件**：`server/routes-admin.mjs`（新：3 个端点；`/api/metrics` 留空位 T06 填）、`server/store.mjs`（`listSafetyEventsPage/listReportsAdminPage/listAuditPage`）、`server/http-util.mjs`（`encodeCursor/decodeCursor/parseLimitParam` 导出）、`server/app.mjs`（`adminRoutes` 创建与分发，位于 `v2.handle` 之后、404 之前）。

**实现要点**：动态 WHERE 用白名单片段拼接（`since/until/source/kind/safety/action`），值全部 `?` 绑定；`ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`（`safety_events`/`admin_audit` 用 `id DESC`）；`total` 用同 WHERE 的 `COUNT(*)`；`ipHashPrefix = ipHash.slice(0,8)`；`reports` 项 = `{ ...reportSummary(record.report), consentStore, consentResearch }`（`reportSummary` 为 null 的坏 JSON 行跳过）；**不**输出 `client_hash`、`user_note`、`report_json`。

**新增测试** `server/tests/v2-admin-read.test.mjs`（≥ 10）：① safety-events：两份报告（一份 item9>0）+ 一次墨侍危机 → 2 条、`source` 各异、`reasons` 枚举数组、文本不含 `client_hash` 列值与备注；② `source=report` 过滤；③ `since>until` → 400 `invalid_time`；`source=nope` → 400 `invalid_source`；④ audit：purge 后最新一条 `admin_purge`、`target` 含 `before=`、`ipHashPrefix` 长度 8 且为 hex；`action=admin_export` 过滤；⑤ reports：`safety=1` 只返回安全标记报告、无 `note`/`userNote`/`clientHash` 字段、含 `consentStore/consentResearch`；`kind=journey` 过滤；⑥ `limit=500` 截断为 200；`limit=abc`/`0` → 400 `invalid_limit`；⑦ `cursor` 翻页：`limit=1` 两次取到不同条目，第二次 `nextCursor` 为 null 或合法；`cursor=bad` → 400 `invalid_cursor`；⑧ viewer 令牌全部可读、`X-Admin-Role: viewer`；⑨ 未配置令牌 → 404；无令牌 → 401。

**验收**：PRD R-05 四条 Given；`npm test` 全绿。

#### T06 · `/api/metrics`（R-11）　依赖：T01、T03、T04　P1

**涉及文件**：`server/metrics.mjs`（新）、`server/routes-admin.mjs`（加 `/api/metrics`）、`server/app.mjs`（finish 钩子 `recordHttp`；`ratelimit.blocked` 处 `recordRateLimit`）、`server/admin-auth.mjs`（`noteFailure` → `metrics.recordAdminAuthFailure()`）。

**新增测试** `server/tests/v2-metrics.test.mjs`（≥ 4）：① 无令牌 401 / 未配置 404 / viewer 200 且顶层键齐全；② 连续 100 次 `GET /api/scrolls` 后 `http.requests ≥ 100`、`p95` 为数字、`byStatus['2xx'] ≥ 100`；③ 触发一次 429 → `rateLimit.blockedByBucket.<bucket> ≥ 1`；一次错令牌 → `admin.authFailed ≥ 1`；④ 响应文本不含 `127.0.0.1`、不含任何路径字符串。

### 批次 C · 用户数据权利 API 与校验收紧

#### T07 · `/api/clients/me` 摘要与导出全部（R-06 后端）　依赖：T01　P0

**涉及文件**：`server/routes-v2.mjs`（`/api/clients/me` 加 GET；新增 `/api/clients/me/export` 分支置于其前）、`server/store.mjs`（`countScrollsByClient/countSafetyByClient/listScrollsByClient/listSafetyEventsByClient`）。

**新增测试** `server/tests/v2-clients-export.test.mjs`（≥ 6）：① summary 计数正确；② export json：client A 2 报告 1 画卷 → `reports.length=2`、`scrolls.length=1`、`Content-Disposition` 含 `ink-museum-my-data-<date>.json`、文本不含 A 的 clientId 原文、不含 `clientIdHash`/`clientHash`；③ client B → 200 且 `reports.length=0`；④ 无 `X-Client-Id` → 400 `invalid_client_id`（summary 与 export 各一）；⑤ `format=csv` → BOM + 表头与 `flattenReportForCsv` 键一致；`format=xml` → 400 `invalid_format`；⑥ 幂等：无数据 `DELETE /api/clients/me` → 200 `{deleted:{reports:0,scrolls:0,safetyEvents:0}}`（R-16(e)）。

#### T08 · 时间与查询参数校验收紧、同意书版本（R-16）　依赖：T01、T05　P1

**涉及文件**：`server/reports.mjs`（`readConsent(value,{consentVersion})`、`validateReportRequest(body,{..., now})`）、`server/routes-v2.mjs`（传参；`adminExport` 用 `readRange`；`adminPurge` 校验 `before ≤ now`）、`server/routes-admin.mjs`（`readRange` 已在 T05 实现 since/until）。

**实现要点**：`generatedAt > now + 5*60*1000` → 400 `invalid_time`；**下界不实现**（§8 #2，若主理人选 B 再加 `now - 400d`）。`consent.version` 允许键：字符串；`!== config.consentVersion` → 400 `invalid_consent`；不落库。

**新增测试** `server/tests/v2-validation-time.test.mjs`（≥ 5）：① `generatedAt = now+1h` → 400 `invalid_time`；`now+1min` → 201；② `purge?before=<now+1d>` → 400 `invalid_time`；③ `admin/export?since=X&until=<X-1s>` → 400 `invalid_time`；④ `consent:{store:true,version:'1.9.0'}` → 400 `invalid_consent`；`version:'2.0.0'` → 201；⑤ `consent:{store:true,version:123}` → 400 `invalid_consent`。

### 批次 D · 前端（api/diag → 设置页/历史页 → 关于页/出处）

> **E2E 影响核查结论**：`grep -rn "cloud-clear\|cloud-delete\|删除云端\|confirmDelete\|historyCloudDelete\|settings-cloud" tests/e2e/*.mjs` → **零命中**。现有 E2E 对设置页只断言声音区（`.settings-audio-toggle/.settings-track/.settings-volume/.settings-custom-*`）与浮层可打开，对关于页只断言文本/链接/关闭。因此 R-06 删除流程改动**不需要同步修改任何现有 E2E 文件**。注意两点：① `full.mjs:512` 用 `#layers .overlay .overlay-close` 的 `first()` 关关于页——新确认浮层叠在设置页之上时同样用 `.overlay-close`/`.confirm-cancel`，不影响；② `v2.mjs:66` 的 `V2_FEATURES` 表只做文件存在性探测，不改。

#### T09 · `api.js` 请求 ID 与错误映射 + `diag.js`（R-15）　依赖：无（可与 A/B/C 并行）　P1

**涉及文件**：`js/api.js`、`js/diag.js`（新）、`content/content.js`（`errors.*`、`ui.cancel`、`settings.diagCopy/diagCopied`）、`js/main.js`（`installDiagnostics` 调用 + `ctx.currentStep/copyDiagnostics`）、`js/report-ui.js`（`finish(ok,id,error)`）、`js/settings.js`（仅「复制诊断信息」按钮）、`scripts/validate-content.mjs`（`REQUIRED_FILES` 加 `js/diag.js`）。

**新增测试**：`tests/unit/web-api-error.test.mjs`（≥ 3）：① `makeRequestId()` 匹配 `/^[A-Za-z0-9._:-]{8,128}$/` 且两次不同；② `mapHttpError(429, null, 'rid1', 12)` 返回含「12」且等于 `CONTENT.errors.rateLimited` 替换值；`mapHttpError(503,null,'rid1')` 含 `rid1`；`mapHttpError(0,null)` 等于 `errors.network`；`mapHttpError(404,...)` 为 null；③ `saveReportRemote` 在 local 模式返回 `{ ok:false, error:{code:'local-mode'} }`（通过 `resolveForcedMode` 注入 `?api=local`——在 Node 单测里用 `globalThis.window={location:{search:'?api=local',protocol:'https:',hostname:'x.test'}}` 桩）。`tests/unit/web-diag.test.mjs`（≥ 3）：① 缓冲上限 20（写入 25 条 → 20）；② 条目字段白名单，`JSON.stringify(entries)` 不含传入的 `note/messages/payload` 键；③ `summarizeUa` 对 iPhone Safari / Android Chrome / Windows Firefox / 空串四例；④ `installDiagnostics` 不调用 `console.error`（桩 `console.error` 计数 = 0）且触发 toast 节流。

**验收**：PRD R-15 验收；E2E「模拟 `/api/reports` 返回 500 → toast 含「编号」」留给 T10 的 E2E 文件一并覆盖。

#### T10 · 删除确认浮层 + 设置页「我的数据」+ 历史页云端区 + 本机导出（R-06 前端）　依赖：T07、T09　P0

**涉及文件**：`js/confirm.js`（新）、`js/data-export.js`（新）、`js/settings.js`（`setgBuildData/setgBuildAbout` 重写）、`js/history.js`（`histBuildCloudSection`）、`js/main.js`（ctx 新方法）、`content/content.js`（`settings.*` 新键）、`scripts/validate-content.mjs`（`REQUIRED_FILES` 加 `js/confirm.js, js/data-export.js`）、`tests/e2e/v2-data-rights.mjs`（新）。

**实现要点**：
- 设置页结构按 PRD §5.1：本机行「本机：报告 N 份 · 画卷 M 幅」（`loadReports(storage).length` / `listLocalScrolls(storage).length`）→ `[导出本机数据][清空本机记录]`（清空仍二连击，不改）；server 模式追加云端块三态；local 模式整段不渲染。
- 云端计数异步：进入时 `ctx.getRemoteSummary()`；pending 显示空、失败显示「云端暂不可见。[再试一次]」；成功后**只更新云端块的文本节点**，不整页 `render()`（避免打断声音区操作）。
- 「删除云端数据」→ `openConfirmDialog`（§3.7）；成功 → `setgNotify(cloudDeleted)` + 计数置 0 + `render()`。
- 历史页：`histBuildCloudSection` 删除按钮 → 同一浮层；**按钮文案改用 `CONTENT.settings.cloudDelete`**（修复存量缺陷：`SCREENING_UI.historyCloudDelete` 键不存在，当前渲染为 `undefined`）；成功后 `clearNode(list)` + 状态文案 + `onCleared()`；失败行内提示在浮层内（不再用 `historyCloudMissing` 表达失败）。
- 本机导出：`buildLocalExportBundle({ reports: loadReports(storage), scrolls: listLocalScrolls(storage), now, appVersion: CONTENT.about.version, contentVersion: CONTENT.version })` → `downloadJson`；不含墨侍对话（`AGENT_KEY` 不读）。
- 云端导出：`ctx.exportRemoteData(format)` 用 `fetch` 取 blob（带 `X-Client-Id`）→ 从 `Content-Disposition` 取文件名 → `downloadJson`/blob 下载。
- 新增 content 键（命名约定：全部在 `settings.*`，删除相关以 `cloud` 前缀；错误文案在顶层 `errors.*`，占位符 `{rid}`/`{sec}`/`{n}`）：`settings.localCountsLine`、`cloudTitle`（`'云端（{state}）'`）、`cloudStates.{connected,unreachable,disconnected}`、`cloudCounts.{reports,scrolls,safetyEvents}`、`cloudHint`、`exportLocal`、`exportRemote`、`cloudUnreachable`、`cloudRetry`、`confirmCloudTitle`、`confirmCloudLead`、`confirmCloudBody`、`confirmDelete`、`cloudDeleteFailed`、`localExported`、`cloudExported`、`contactRow`（「联系与反馈」）、`aboutButton`。文案须过 `lint-copy`（无套话/无 emoji/无「准确率」）。

**新增测试**：`tests/unit/web-data-export.test.mjs`（≥ 4）：① `buildLocalExportBundle` 结构（`exportedAt/schemaVersion/app/reports/scrolls`，`scrolls[i].image` 为 dataURL）；② 不含 `agent`/`messages` 字段；③ `formatCounts` 用 content 模板生成「报告 2 份 · 画卷 1 幅 · 安全事件 0 条」且 0 条时省略安全事件段（按实现约定）；④ `exportFilename('ink-museum-my-data', date)` → `.json` 后缀且日期 `YYYY-MM-DD`。`tests/e2e/v2-data-rights.mjs`（新，≥ 6 checks，server 模式起干净实例并预置 2 报告 1 画卷）：① 设置页显示「云端（已连接）：报告 2 份 · 画卷 1 幅」；② 点「删除云端数据」→ 浮层 `.confirm-counts` 文本含「2 份」「1 幅」；③ 「确认删除」→ toast「云端数据已删除。」→ 计数 0 → `/api/admin/stats.reports` 减 2；④ 路由拦截 `/api/clients/me` 返回 500 → 浮层显示含「编号」且「再试一次」可见、浮层未关闭；恢复路由后点「再试一次」成功；⑤ local 模式（`?api=local`）不渲染云端块，点「导出本机数据」触发下载且 JSON 含全部本机报告（Playwright `download` 事件）；⑥ 拦截 `/api/reports` 返回 500 → 报告页 toast 含「编号」（R-15 E2E）；全程 0 console error。

#### T11 · 关于页「联系与反馈」+ 出处文案 + 内容门禁（R-10、R-19）　依赖：无　P0/P1

**涉及文件**：`content/content.js`（`about.*` 新键；`about.credits`、`ethics.credits` 出处改写）、`js/main.js`（`buildAboutBody` L421 之后插入 `addAboutContactSection(wrap, about)`：标题 + 说明 + `<ul class="about-links">` 三链接，`rel="noopener noreferrer"`，空值不渲染）、`js/settings.js`（版本区底部「联系与反馈 [关于墨馆]」→ `ctx.openAbout()`）、`scripts/validate-content.mjs`（新校验）、`tests/e2e/copy-audit.mjs`（新断言）、`tests/e2e/v2-about-contact.mjs`（新）。

**实现要点**：`feedbackUrl` 默认 `https://github.com/kleinblue-dev/ink-museum/issues`；`contactEmail:''`、`privacyPolicyUrl:''`；`credits` 文案按 PRD R-19 原文；`validate-content`：`feedbackUrl` 非空且 `^https://`；`contactEmail` 空 或 `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`；`privacyPolicyUrl` 空或 `^https://`。

**新增测试**：`tests/unit/web-content-v21.test.mjs`（≥ 2）：① `about.feedbackUrl` 以 `https://` 开头、`about.contactEmail` 为空或匹配邮箱正则；② `about.credits` 与 `ethics.credits` 均含「CC BY 2.5」且与 `content/audio.js` 的 credit 字段不矛盾（含「流水」与「CC BY 2.5」）。E2E `v2-about-contact.mjs`（≥ 3 checks）：关于页含「联系与反馈」标题与一个 `https://github.com/` 链接；0 外链**请求**（仅 `<a>`）；设置页存在跳转关于页的按钮。`copy-audit.mjs` +1：「关于页文本包含 CC BY」。

### 批次 E · 静态缓存一致性

#### T12 · 静态资源 ETag/304 与 Cache-Control 分级 + nginx 头统一（R-14 + Q6）　依赖：无　P1

**涉及文件**：`server/static.mjs`、`deploy/nginx.conf`（L93-97）、`server/security.mjs` + `server/config.mjs`（`CSP_REPORT_URI` → `config.cspReportUri`）、`server/app.mjs`（L347 传参）、`server/tests/static-cache.test.mjs`（新）、**`server/tests/static.test.mjs:45`（仅当 §8 #1 获批）**。

**实现要点**：
- `ETag: W/"<size>-<mtimeMs>"`；`Last-Modified: new Date(Math.floor(mtimeMs/1000)*1000).toUTCString()`。
- 304 判定：`If-None-Match` 存在 → 按 `,` 拆分、去 `W/` 前缀与空白后任一等于 etag 或为 `*` → 304；否则若 `If-Modified-Since` 可解析且 ≥ 文件 mtime（秒级）→ 304。304 响应只带 `ETag/Last-Modified/Cache-Control` 与安全头，无 body。
- Cache-Control：`.html/.htm` → `no-cache`；`.js/.mjs/.css` → `public, max-age=0, must-revalidate`；其余 → `public, max-age=3600`（**不变**）。
- `app.mjs#handleImage`（`/api/scrolls/:id/image`）**不动**（`api.test.mjs:79` 断言 `public, max-age=3600`）。
- nginx：静态 location 删除 `expires 1h;` 与 `add_header Cache-Control "public, max-age=3600";`，保留 `proxy_pass`；注释说明「Cache-Control 统一由后端下发（与 CSP 同一原则）」。`/api/` location 的 `add_header Cache-Control "no-store"` 见 §8 #3（本任务默认**不动**）。
- CSP：`applySecurityHeaders(res, reportUri)`，`reportUri` 非空时 `Content-Security-Policy = CSP_POLICY + '; report-uri ' + reportUri`；`REPORT_URI` env。

**新增测试** `server/tests/static-cache.test.mjs`（≥ 5）：① `GET /js/app.js` 200 带 `ETag` 匹配 `/^W\/"\d+-\d+"$/` 与 `Last-Modified`；② 带 `If-None-Match` 再请求 → 304、无 body、仍带 `ETag`；③ `If-Modified-Since` = 上次 `Last-Modified` → 304；早 1 天 → 200；④ `/` 与 `/nested/deep/` → `no-cache`；⑤ 修改文件（追加字节）后旧 `If-None-Match` → 200 且新 ETag 不同；⑥ `REPORT_URI=https://x.test/csp` 时 CSP 以 `; report-uri https://x.test/csp` 结尾，未设置时严格等于 `CSP_POLICY`。

**验收**：PRD R-14 两条 Given（经 nginx 的 `curl -sI` 单 `Cache-Control` 由 T15 部署冒烟覆盖）。

### 批次 F · 部署与脚本

#### T13 · 代码规模门禁 `check-size` + CI 归位 + lint-copy 严格化（R-17、R-07）　依赖：T01–T12 全部完成（基线要在代码定型后测）　P0/P1

**涉及文件**：`scripts/check-size.mjs`（新）、`package.json`、`.github/workflows/ci.yml`（新）、`deploy/github-actions-ci.yml`（删）、`scripts/lint-copy.mjs`（L36 缺失→error；targets 加 `content/admin.js` 仅在 T17 完成时）、`tests/unit/check-size.test.mjs`（新）。

**实现要点**：
- 阈值表（行数 = `\n` 计数 + 1，与 `wc -l` 口径一致）：`js/journey.js 1800`、`js/ink/engine.js 1600`、`server/app.mjs 700`、`server/routes-v2.mjs 700`、`server/store.mjs 700`、`server/routes-admin.mjs 600`、其他 `js/*.js`/`server/*.mjs`（含 `js/admin/*.js`、`server/admin-auth.mjs`、`server/logger.mjs`、`server/metrics.mjs`）600、单个 `content/*.js` 1200。超限 → 打印 `文件 当前 超出 N 行`，退出 1。排除 `js/ink/demo.js`？——不排除，按 600。
- `package.json`：`"check:size": "node scripts/check-size.mjs"`，`"check": "... && node scripts/lint-copy.mjs && node scripts/check-size.mjs"`。
- `ci.yml`：`on: push[main] / pull_request / workflow_dispatch`；`strategy.matrix.node-version: ['22','24']`；步骤：`npm test` → `validate-content` → `check-encoding` → `lint-copy`（**直接执行**，无 `if [ -f ]` 兜底）→ `check:size` → `build-standalone` → upload artifact；独立 job `docker`（ubuntu，Node 24）：`docker build -f deploy/Dockerfile -t ink-museum:ci .` → `docker run -d -p 8790:8790 -e CLIENT_HASH_PEPPER=ci-pepper-0123456789abcdef0123456789abcdef ink-museum:ci` → 轮询 `/api/health` ≤60s → `curl -fsS` 断言 `ok:true`；job `units`（ubuntu）：`systemd-analyze verify deploy/mozhu.service deploy/mozhu-backup.service deploy/mozhu-backup.timer`（T14/T15 产物就绪后启用，本任务先写 `continue-on-error: false` 并在 T14/T15 完成前注释掉）。

**新增测试** `tests/unit/check-size.test.mjs`（≥ 2）：① 对临时目录（写入 5 行文件、阈值 4）→ 退出 1 且输出含「超出 1 行」；等于阈值 → 0；② 对真实仓库运行 → 退出 0（当前基线）；③ 读取 `.github/workflows/ci.yml` 文本：含 `node-version`、`docker build`、`lint-copy` 且**不含**「跳过」兜底（`if [ -f scripts/lint-copy.mjs ]`）。

#### T14 · 备份自动化：`--keep-days`、恢复演练脚本、systemd timer（R-08）　依赖：T03（drill 用 `?deep=1`）　P0

**涉及文件**：`scripts/backup.mjs`、`scripts/backup-drill.mjs`（新）、`deploy/mozhu-backup.service`、`deploy/mozhu-backup.timer`、`deploy/docker-compose.yml`（注释推荐绑定挂载）、`package.json`（`backup:drill`）、`tests/unit/backup-drill.test.mjs`（新）、`tests/e2e/v2-deploy-check.mjs`（+「备份→演练」项）。

**实现要点**：
- `backup.mjs`：`--keep-days <n>`（正整数）；备份成功后 `pruneBackups(outDir, n)`：仅匹配 `^ink-museum-backup-\d{8}T\d{6}Z\.tar$`，`mtime < now - n*86400000` → `rm`；摘要 `pruned: [names]`, `prunedCount`。`manifest.app.version` 改读 `SERVER_VERSION`。
- `backup-drill.mjs`：`--out-dir <dir>`（默认 `./backups`）、`--keep`（保留临时目录）。流程：取最新 tar（按文件名时间戳倒序）→ `spawnSync(node, ['scripts/restore.mjs', tar, '--data-dir', tmp, '--force'])`，非 0 → `DRILL FAIL`（sha256 篡改在此被拦截，且未启动服务）→ `parseTar`（`import { parseTar } from './backup.mjs'`）读 `manifest.json` 的 `database.tables` → `createApp({ dataDir: tmp, port: 0, host:'127.0.0.1', logger: silentLogger, adminToken: <32 位随机>, agentService: stub })` → `listen()` → `GET /api/health?deep=1`（Bearer）→ 比对 `dbStats.reports/scrolls` 与 `manifest.tables.reports/scrolls`（`safety_events`、`admin_audit` 亦比对）→ 全等 → 打印 `DRILL PASS` 退出 0；否则 `DRILL FAIL` 退出 1；`finally` 关闭 app、删临时目录。全程不触碰 `DATA_DIR`。
- systemd 单元按 PRD R-08(b)；`ReadWritePaths=/var/backups/mozhu`、`ProtectSystem=strict`、`User=mozhu`。
- compose：在 `volumes:` 注释里把「绑定挂载 + 宿主机 `backup.mjs`」标为**推荐**；不加 `backup` profile 服务（镜像不含 `scripts/`，避免改 Dockerfile 复制范围）。

**新增测试** `tests/unit/backup-drill.test.mjs`（≥ 4，spawn 版）：① `--keep-days 30`：造 2 份备份、把 1 份 `utimes` 改为 40 天前 → 运行后旧文件被删、`--json` 摘要 `prunedCount===1`、新备份存在且 `manifest.integrity==='ok'`（通过再次 `backup.mjs --json` 的 `database.integrity`）；② 合法备份 → `backup-drill.mjs --out-dir` 输出 `DRILL PASS`、退出 0、临时目录已清理、生产 `museum.db` mtime 不变；③ 篡改 tar 内 `museum.db` 一个字节 → 退出 1、输出不含 `DRILL PASS`、无进程残留；④ `backup-drill.mjs` 对空目录 → 退出 1 且提示「找不到备份」。`v2-deploy-check.mjs` +4：备份 → `--keep-days` → 演练 PASS → timer 单元文件存在且可被 `systemd-analyze`（Linux 时）通过。

#### T15 · 日志轮转 + 容器/systemd 加固（R-12、R-13）　依赖：T02、T12　P1

**涉及文件**：`deploy/logrotate/mozhu.conf`、`deploy/journald-mozhu.conf`、`deploy/docker-compose.yml`、`deploy/Dockerfile`、`deploy/mozhu.service`、`tests/e2e/v2-deploy-check.mjs`（+Docker 冒烟）。

**实现要点**：`logrotate`（`/var/log/mozhu/*.log` daily/rotate 14/compress/missingok/notifempty/copytruncate）；journald drop-in（`SystemMaxUse=200M`、`MaxRetentionSec=30day`）；compose `init: true`、`read_only: true`、`tmpfs: [{ target: /tmp }]`、`cap_drop: ["ALL"]`；Dockerfile `FROM node:24.<最新 minor>-slim`（实现时 `docker manifest inspect` 确认标签存在并记录到 RELEASE.md）；`mozhu.service` 注释 `# MemoryMax=512M`、`# TasksMax=64`。

**新增检查**（`v2-deploy-check.mjs` ≥ 4，有 Docker 时执行，无 Docker 标 pending）：① `docker build` 成功；② `docker run` 60s 内 `healthy`；③ `docker exec mozhu touch /app/x` 失败（只读根）；④ `docker exec mozhu sh -c 'echo > /data/.probe && rm /data/.probe'` 成功；⑤ 无 pepper 启动 → 容器退出码 1、日志含 `CLIENT_HASH_PEPPER`。

### 批次 G · 文档同步与版本号

#### T16 · 发布手册 + 五份文档同步 + 版本 bump（R-18、Q7）　依赖：T01–T15　P1

**涉及文件**：`docs/RELEASE.md`（新）、`docs/DEPLOY.md`、`docs/API.md`、`docs/SECURITY.md`、`docs/PRIVACY.md`、`README.md`、`package.json`、`server/config.mjs`（`SERVER_VERSION` 已在 T02 改）、`deploy/Dockerfile`（label）、`deploy/docker-compose.yml`（image tag）、`content/content.js`（`about.version`）、`scripts/backup.mjs`（T14 已改）。

**要点**：版本 2.1.0 落点清单 = `package.json.version` / `SERVER_VERSION` / Dockerfile `org.opencontainers.image.version` / compose `image:` / `content.about.version` / `backup.mjs manifest.app.version`（经 import）。**不 bump**：`CONTENT.version`（2.0.0）、`CONSENT_VERSION`（2.0.0）、`REPORT_VERSION`/`REPORT_SCHEMA_VERSION`、`schema_version` meta（`app.mjs:94` 保持 `'2.0.0'`，测试断言）。`API.md` 新端点/错误码/角色矩阵/503/`X-Admin-Role`/`X-Health-Depth`；`SECURITY.md §6` 日志字段表（§3.3）、§4/§10 更新；`PRIVACY.md §6` 增加「导出全部」路径与删除核验方法；`README.md` v2.1 变更摘要 + 测试数量（以 `npm test` 实际输出为准）。`check-encoding` PASS。

### 批次 H · 管理后台最小 Web UI（最后做；质量压力大时第一个砍）

#### T17 · `admin.html` + `js/admin/*` + `css/admin.css` + `content/admin.js`（R-09 + Q5）　依赖：T04、T05、T06、T12（`/admin` 别名）　P1

**涉及文件**：`admin.html`、`js/admin/main.js`、`js/admin/api.js`、`js/admin/views.js`、`css/admin.css`、`content/admin.js`、`server/static.mjs`（`/admin` → `/admin.html`）、`scripts/lint-copy.mjs`（targets 加 `content/admin.js`）、`scripts/build-standalone.mjs`（禁止 admin 模块进入 bundle 的断言）、`deploy/Dockerfile`（`COPY admin.html ./`）、`tests/unit/web-admin-core.test.mjs`、`tests/e2e/v2-admin-ui.mjs`。

**实现要点**：
- `admin.html`：仅 `<link rel="stylesheet" href="css/admin.css">` 与 `<script type="module" src="js/admin/main.js">`，**无内联**。首行固定「去标识视图：不含匿名编号哈希、备注与对话原文」。
- `js/admin/api.js`：`adminFetch(path, { token, method })` → `{ ok, status, data, rid, role }`（读 `X-Admin-Role`、`X-Request-Id`）；错误文案走 `mapHttpError`（import 自 `js/api.js`）。
- `js/admin/main.js`：无 `sessionStorage['ink-museum.admin.token']` → 登录框；`GET /api/admin/stats` 校验令牌并取角色；五个 tab（概览/安全事件/审计/报告/导出与清理*）；`*` 仅 `role==='admin'` 渲染；清理需输入日期 + 勾选「我知道这不可恢复」后才可点。
- `js/admin/views.js`：纯渲染函数（`renderOverview/renderSafety/renderAudit/renderReports/renderExport`），复用 `ui.js#el/button/openOverlay?`（只用 `el/button`）。
- standalone 排除断言：`build-standalone.mjs` 在 `collect(entryAbs)` 后：`const banned = moduleOrder.filter((m) => /[\\/]js[\\/]admin[\\/]|[\\/]content[\\/]admin\.js$/.test(m.abs)); if (banned.length) err(...)`。

**新增测试**：`tests/unit/web-admin-core.test.mjs`（≥ 2）：① `adminFetch` 解析 `X-Admin-Role/X-Request-Id`（用全局 `fetch` 桩）；② `shouldShowExport(role)` 与 `canPurge({ role, date, checked })` 纯函数矩阵。`tests/e2e/v2-admin-ui.mjs`（≥ 8 checks，server 模式配双令牌）：① `GET /admin` 200 且 HTML 无 `<script>` 内联体/`<style>`；② 无令牌显示登录框；③ viewer 令牌：概览卡片可见、导出/清理区不渲染；④ 安全事件 tab 按天分组、只显示枚举原因；⑤ 审计表格含 `ipHashPrefix` 8 位；⑥ admin 令牌：导出与清理区可见，purge 按钮在未输入日期/未勾选时 disabled；⑦ 执行 purge（`before=2000-01-01`）→ 200 提示；⑧ 0 console error、0 CSP 违规；⑨ `node scripts/build-standalone.mjs` 产物不含 `admin-panel`。

---

## 6. 依赖包列表

**无。** 全部使用 Node ≥22.5 内置模块：`node:http`、`node:sqlite`、`node:crypto`、`node:fs`/`node:fs/promises`、`node:path`、`node:url`、`node:child_process`（仅脚本/测试）。前端无构建、无 npm 依赖、无外链。`package.json` 不新增 `dependencies`/`devDependencies`。

---

## 7. 共享知识 / 跨文件约定

### 7.1 logger 注入路径

| 环节 | 约定 |
|---|---|
| 创建者 | `createApp()`：`const log = createLogger({ format: config.logFormat, level: config.logLevel, out: logger })`；`options.logger` 仍是 **sink**（Console 形状），测试不改 |
| 传递 | `openStore({ logger: log })` → `openDatabase/importLegacyScrolls({ logger: log })`；`createV2Routes({ logger: log, adminAuth, metrics })`；`createAdminRoutes({ log, adminAuth, metrics })`；`createAgentBridge({ logger: log })` / `loadAgentService({ logger: log })`；`createStaticHandler({ logger: log })`；`sendUnknownError(req, res, error, log)` |
| 调用形态 | 一律 `log.info('event.name', { ...fields })`；兼容 `log.warn(record)`（agent service）与 `log.info('文本')`（兜底 `app.log`） |
| 禁区 | 任何字段不得含 body / clientId 原文 / note / 对话 / 令牌 / IP 原文 / query string；`path` 一律取 `url.pathname` |
| 首行契约 | 只有 `index.mjs` 写横幅；横幅前 sink 输出进缓冲，横幅后 `release()`。`createApp()` 无横幅 |
| 测试 | `helpers.mjs#createJsonCapturingLogger()` 返回 `{ lines, records(), byEvent(name) }`，内部用 `createLogger({ format:'json', out })` 包一层以断言结构化字段 |

### 7.2 新增环境变量（同步到 `.env.example`，全部可选）

| 变量 | 默认 | 说明 |
|---|---|---|
| `NODE_ENV` | `development` | `production` 时启用 fail-fast + JSON 日志默认 |
| `LOG_FORMAT` | `production ? json : text` | `json\|text`，非法值启动报错 |
| `LOG_LEVEL` | `info` | `debug\|info\|warn\|error` |
| `ADMIN_VIEWER_TOKEN` | 空 | 只读令牌（≥32 字符；不得与 `ADMIN_TOKEN` 相同） |
| `ADMIN_AUTH_LIMIT_MAX` | `10` | 管理鉴权失败桶 |
| `ADMIN_AUTH_LIMIT_WINDOW_MS` | `900000` | 15 分钟 |
| `CSP_REPORT_URI` | 空 | 非空时 CSP 追加 `report-uri`（观察期用） |

`.env.example` 同步修改：`CLIENT_HASH_PEPPER` 注释改为「**production 必填**；留空时 development 用内置开发盐并警告，production 拒绝启动」；`ADMIN_TOKEN` 注释补「≥32 字符」。

### 7.3 前端约束（standalone 拼接）

- 新模块只能被 `main.js` 依赖图引用（`js/admin/*` 例外，它不被 `main.js` 引用）。
- 单行 `import { a, b } from './x.js'`；具名导出；无 default 导入/导出；无动态 `import()`；无 `export {}` 再导出。
- **顶层标识符全局唯一**（拼接后同作用域）：常量用模块前缀 `DIAG_`、`CFM_`、`DEX_`；函数用 `diag*`/`confirm*`/`export*`/`download*` 前缀；禁止与现有 `SET_STYLES/HIST_STYLES/REP_TEXT/…` 重名。
- 所有可见文案来自 `content/`；占位符替换风格沿用 `.replace('{n}', …)`；文案须过 `lint-copy`（无 AI 套话、无医疗承诺、无 emoji、无「准确率」）。
- 不新增外链（`about.feedbackUrl/privacyPolicyUrl` 只作 `<a href>`，不自动加载）。

### 7.4 后端约定

- 错误体 `{ error: { code, message } }`，无堆栈；`sendError` 必经 `http-util.mjs`（打 `__errorCode`）。
- 管理端点顺序：405 → `requireAdmin`（404/429/401）→ 读桶 → 业务；写端点 `role='admin'`，读端点 `role='viewer'`。
- 分页：`{ items, total, nextCursor }`，cursor 为 `o:<offset>` base64url，`limit` 缺省 50、上限 200。
- 时间参数一律 `canonicalIso`；区间校验 `since < until`。
- 测试辅助新增：`RELAXED_LIMITS.adminAuth`、`TEST_VIEWER_TOKEN`（`'test-viewer-token-please-change'`，31 字符，非 production 仅警告）、`createJsonCapturingLogger()`、`startProductionCli()`。

---

## 8. 待明确事项（需主理人拍板；已给建议）

| # | 事项 | 源码事实 | 建议 |
|---|---|---|---|
| **1** | **R-14 js/css `max-age=0` 与现有断言冲突** | `server/tests/static.test.mjs:45` 对 `/css/app.css`、`/js/app.js`、`/js/app.mjs`、`/data/masks.json` 等 **11 个路径统一断言 `/max-age=3600/`**；PRD 要求 js/css 改 `max-age=0, must-revalidate`（这正是解决「新旧模块混载」的核心，若保留 3600 则 ETag 在 1 小时内根本不会被协商）。媒体 1 天同样冲突（`v2-security.test.mjs:198`、`static.test.mjs:45`），**已按保持 3600 设计** | **批准修改 `static.test.mjs:45` 这一行断言**（按文件类型分组：js/mjs/css → `/max-age=0/` + `/must-revalidate/`；其余 → `/max-age=3600/`）。这是 PRD 明确要求的头变更，不是为过测试而削弱断言。若不批准：T12 退化为「仅加 ETag/Last-Modified/304 + 保持 3600」，并在 RELEASE.md 记录「混载窗口仍为 1h，需 nginx 侧 `Cache-Control` 删除后由后端统一」 |
| **2** | **R-16(a) `generatedAt` 下界 400 天与现有测试夹具冲突** | `v2-export-admin.test.mjs:272-280` 用 `generatedAt: '2020-01-01'` 期望 201（purge 测试依赖它） | **方案 A（默认，已按此设计）**：只加上界 `now+5min`，不加下界。理由：① 设备时钟错误（常见）会导致用户合法保存被 400；② 下界防护的「绕过留存策略」实际是自我伤害（让数据被 purge），无外部风险。**方案 B**：坚持 PRD 下界 → 需把该测试夹具日期改为 400 天内（如 `2026-06-01`，同时 `before` 改为对应值），断言不变但夹具变了，请明确授权 |
| **3** | nginx `/api/` location 的 `add_header Cache-Control "no-store"` 造成 API 图片路由双头 | `app.mjs#handleImage` 对 `/api/scrolls/:id/image` 发 `public, max-age=3600`，nginx 又追加 `no-store` → 两个 `Cache-Control`；且 nginx 规则是 location 内一旦有 `add_header` 就不再继承 server 级 `add_header`（HSTS / X-Frame-Options 对该 location **失效**）——现有静态 location 也有同样问题，T12 删除后反而修复 | 建议一并删除 `/api/` 的 `add_header Cache-Control "no-store"`（后端所有 API 响应已自带 `Cache-Control`），让 HSTS/X-Frame-Options 重新覆盖 API 与静态。属 R-14 「统一由后端」原则的自然延伸；**默认纳入 T12**，若主理人希望严格最小变更则只改静态 location |
| **4** | PRD R-03 深检字段 `db:{sizeBytes,…}` 与现有顶层 `db:'sqlite'`（字符串）同名 | `app.mjs:161`；E2E `v2.mjs:1144` 断言 `health.db === 'sqlite'` | 深检改用 **`dbStats`** 键（已按此设计），`/api/metrics` 同名 `dbStats` |
| **5** | 「`SELECT 1 … 超时 2s」在 `node:sqlite` 同步 API 下不可强制 | `DatabaseSync` 无语句级超时；锁等待上界由 `busy_timeout=5000` 决定 | `ping()` 用 try/catch 判失败；文档写「探测上界 ≈ busy_timeout」；不做 worker 线程（违背最小变更） |
| **6** | R-16(d) 前端「始终带 `consent.version`」与 R-18「灰度：Pages 先、后端后」冲突 | v2.1 前端 → v2.0 后端：`readConsent` 对未知键 `version` 返回 400 `invalid_consent` → **所有云端保存失败** | 已设计门控：`/api/health.features.consentVersion` 存在才带（§3.5）。DEPLOY/RELEASE 必须写明「后端先于 Pages 或等价」 |
| **7** | R-19 只提 `about.credits`，但 `ethics.credits`（L28）也含「环境声为程序化合成」 | `buildAboutBody` 取 `about.credits \|\| ethics.credits`，实际只渲染前者；但 `/api/content` 会把 `ethics.credits` 下发给客户端 | **两处同步改**（已纳入 T11），避免 API 消费者看到矛盾文案 |
| **8** | R-01 令牌长度检查只写了 `ADMIN_TOKEN` | `ADMIN_VIEWER_TOKEN` 同为鉴权凭据 | 对称检查（`admin_viewer_token_short`，已纳入 §3.4）；另外 `TEST_ADMIN_TOKEN`（31 字符）与 E2E 的 `'qa-admin'` 在非 production 只触发警告，**不影响任何现有测试** |
| **9** | R-15 全局兜底「不调用 `console.error`」与 E2E「0 console error」探错能力的张力 | 若监听器 `preventDefault()`，浏览器不再输出未捕获错误，E2E 将看不到真实回归 | 监听器**不** `preventDefault`、不 `console.error`：只做 toast + 诊断缓冲，浏览器默认控制台输出保留（已按此设计） |
| **10** | R-05 只读端点是否写审计 | PRD 未要求 | **不写**（避免 1–2 名运营者的日常查询刷爆审计表）；枚举预留 `admin_read` |
| **11** | `/api/admin/stats` 权限从 admin 放宽到 viewer（PRD R-04 矩阵） | 现有测试全部用 admin 令牌，放宽不破坏 | 按 PRD 执行；`docs/API.md` 角色矩阵同步 |
| **12** | Dockerfile 基础镜像 pin minor | PRD 示例 `24.14-slim`，无法离线核实该 tag 当前存在 | 实现时 `docker manifest inspect node:<x>-slim` 取 **24.x 最新** 并记录到 `RELEASE.md`；CI 的 docker job 用同一 tag |
| **13** | R-08(d) compose `backup` profile vs 文档化绑定挂载 | `deploy/Dockerfile.dockerignore` 排除了 `scripts/`，镜像内没有 `backup.mjs`；加 profile 服务需改 Dockerfile 复制范围 | 选**文档化绑定挂载**（compose 注释标为推荐），不改 Dockerfile |

---

## 附：PRD 行号 / 现状描述核对结果（以源码为准）

| PRD 描述 | 核对 | 结论 |
|---|---|---|
| `app.mjs L361–366` 访问日志仅 `/api/*` | ✅ 一致 | — |
| `settings.js L424 () => {}` 删除失败静默 | ✅ 一致（L424） | — |
| `routes-v2.mjs` 收到 `logger` 但 `void logger` | ✅ L126 | — |
| `config.clientHashPepperIsDev` 已计算未使用 | ✅ `config.mjs:181/224` | — |
| `static.mjs` js/css `max-age=3600` 无 ETag | ✅ L34、L196 | — |
| nginx 双 `Cache-Control` | ✅ L94-95 | — |
| `journey.js 1733 行 / engine.js 1492 行` | ✅ `wc -l` 一致 | R-17 阈值 1800/1600 可过 |
| `.github/workflows/` 不存在；lint-copy 有跳过兜底 | ✅ 兜底在 `ci.yml:46-52` 与 `lint-copy.mjs:36` | T13 两处都改 |
| `/api/health` 固定 7 字段 | 实际 `ok/version/mode/serverVersion/contentVersion/db/features/time` = **8** 键 | 不影响设计；`api.test.mjs` 只断言其中 5 个值 |
| R-03「`SELECT 1` 超时 2s」 | 同步 API 不可强制 | §8 #5 |
| R-14「媒体 1 天」 | 与两处旧断言冲突 | §8 #1（已按 3600 设计） |
| R-16(a)「400 天下界」 | 与 purge 测试夹具冲突 | §8 #2 |
| R-06「历史页 `historyCloudDelete` 复用浮层」 | `historyCloudDelete` 不是函数名；它是 `history.js:369` 引用的文案键 `SCREENING_UI.historyCloudDelete`，**但 `content/report.js` 里并不存在这个键**（L150-158 只有 `historyCloud/historyCloudMissing/historyCloudDeleted`）→ server 模式下记录页「删除云端」按钮当前渲染为 `undefined`（**存量缺陷**，E2E 未覆盖所以未暴露） | 设计按行为处理（`histBuildCloudSection` 的删除按钮）；**T10 顺带修复**：按钮文案改用 `CONTENT.settings.cloudDelete`，不再依赖缺失的键 |
| Q9「`/api/health?deep=1` 带令牌」 | 主理人补充「降级浅检 200」 | §3.5 已设计 |
