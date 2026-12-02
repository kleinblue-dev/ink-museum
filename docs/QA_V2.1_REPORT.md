# 墨馆 ink-museum v2.1.0 · 独立验收报告（QA）

| 项 | 值 |
|---|---|
| 版本 | v2.1.0（基线 v2.0.0，快照 `ink-museum-src-v2.0.0-20261202.zip`） |
| 验收人 | 严过关（QA）· 独立验收，不采信工程师自报数字，全部自行复跑 |
| 日期 | 2026-12-02 |
| 环境 | Windows 10 / Git Bash · Node **v22.22.2** · npm 10.9.7 · Docker 28.5.1（Docker Desktop，可用）· 无 nginx / 无 systemd / 无浏览器（Playwright 不可用） |
| 方法 | `npm test` ×2 + 逐条 curl/node 直打 API（自写断言脚本）+ v2.0.0 快照 `diff -ru` 反作弊 + Docker 实构建实跑 |

---

## 0. 结论摘要（先读这一节）

> **最终裁定：✅ PASS（准予上线）** —— 第 1 轮发现的 4 项阻断问题已全部修复并经第 2 轮实跑复验通过。
> 第 2 轮证据见 **§12**；第 1 轮原始发现保留在 §1–§11（作为修复前基线记录）。

| 维度 | 第 1 轮（修复前） | 第 2 轮（修复后） |
|---|---|---|
| `npm test` | 360 pass / 0 fail / 0 skip / 0 todo | **372 pass / 0 fail / 0 skip / 0 todo** ✅ |
| 四门禁 `npm run check` | PASS | **PASS** ✅ |
| `build:standalone` | PASS，不含管理后台 | **PASS，不含管理后台** ✅ |
| 反作弊（旧断言是否被动过） | ✅ 无作弊（仅批准的一行 + 3 处纯新增） | 未复发：新增测试均为加强 ✅ |
| 临床红线（instruments / assessment / safety / report） | ✅ 零改动 | 未变更 ✅ |
| R-01～R-19 功能面 | 基本达成，`dbStats` 有 Bug | **全达成，`dbStats` 已修** ✅ |
| 安全（静态泄漏） | ❌ P0（DB+WAL 可下载）+ P1（源码/文档可读） | ✅ **全部 404**，白名单生效 ✅ |
| 部署配置 | Docker 实跑通；RELEASE 缺待办/回滚 | ✅ **Docker 重建后仍 healthy**；**RELEASE §7（21 项/7 个 A 级）+ §8 回滚（含清 `-wal/-shm`）已补** ✅ |
| **最终裁定** | ❌ FAIL（1×P0 + 2×P1 + 1×P2） | ✅ **PASS** |

**一句话**：工程师报的测试与门禁数字全部真实、没有作弊；第 1 轮我推翻的是**安全项**（静态服务把仓库根当公开目录，默认数据布局下匿名可下载整个 SQLite 库与 WAL）与一处 `dbStats` 源码 Bug。工程师按白名单 + 启动期配置守卫修复后，**我逐条实跑复验：泄漏面全部 404、允许项全部 200、体积字段与磁盘字节完全一致、Docker 重建后仍 healthy**，故改判 PASS。

---

## 1. 回归与门禁（全部实跑）

### 1.1 `npm test`

```
# run 1 / run 2 / run 3（改动 e2e 测试后）
1..360
# tests 360
# pass 360
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3856 / 3831 / 3859
```

- 3 次运行数字完全一致，**稳定**。
- `fail=0 skipped=0 todo=0`，满足「≥360、无跳过、无待办」。
- 新测试文件（12 个）确实存在：`server/tests/{config-production,logger,static-cache,v2-admin-auth,v2-admin-read,v2-clients-export,v2-health,v2-logging,v2-metrics,v2-validation-time}.test.mjs`、`tests/unit/{backup-drill,check-size,web-admin-core,web-api-error,web-content-v21,web-data-export,web-diag}.test.mjs`。

### 1.2 `npm run check`（四门禁）

```
墨馆 v2 内容/资产门禁 PASS   version=2.0.0 scenes=6 emotions=6 资产 26 个 量表 16 题 危机热线 12356
扫描 178 个文本文件 → PASS 编码检查通过
lint-copy：扫描 11 个文案源 → PASS 文案门禁（无 AI 套话 / 无医疗承诺 / 无 MBTI / 无 emoji）
check-size PASS：49 个文件均未超行数上限
```

- `check-size` 反验证（我自己加严跑一遍）：`node scripts/check-size.mjs --limit js/journey.js=100` → **exit 1** + `js/journey.js 1733 超出 1633 行（上限 100）`，说明门禁不是空转。
- 最紧的文件：`js/settings.js 589/600 (98%)`、`js/journey.js 1733/1800 (96%)`、`js/screening.js 568/600 (95%)`、`server/store.mjs 665/700 (95%)`。
- 阈值未放宽：`js/report-ui.js 800`、`js/state.js 700`、`js/main.js 650` 三个基线遗留文件的阈值均 **严于** PRD R-17 的「其他 js 800」；其余 `js/*` / `server/*` 实际用 **600**（PRD 是 800）→ 比需求更严，不是放水。

### 1.3 `npm run build:standalone`

```
standalone.html 生成：dist\standalone.html  7542KB  模块 34 个 / 内联资源 22 处 / 掩膜 11 块
PASS
```

产物结构检查：
- `grep -c "content/admin.js\|js/admin"` = **0**；`grep -c admin` = 0 → 管理后台模块未进单文件产物 ✅
- `<!doctype html>` ×1、`</html>` ×1、无 `src="http…"`/`href="http…"` 外链 ✅（可离线打开）

---

## 2. 反作弊核查（v2.0.0 快照 `diff -ru`）

快照解压到 `/tmp/qa-v200-758/ink-museum`（**未**解压进项目内），对比 `server/tests/`、`tests/unit/`、`tests/e2e/`。

### 2.1 名称级差异

| 类别 | 文件 |
|---|---|
| 旧文件**被修改** | `server/tests/helpers.mjs`、`server/tests/static.test.mjs`、`tests/e2e/copy-audit.mjs`、`tests/e2e/v2-deploy-check.mjs` |
| 新增文件 | `server/tests/` 10 个、`tests/unit/` 7 个、`tests/e2e/` 3 个（v2-data-rights / v2-about-contact / v2-admin-ui） |
| **被删除** | **无** |

### 2.2 逐个旧文件断言核对

| 文件 | 改动性质 | 判定 |
|---|---|---|
| `server/tests/static.test.mjs:45` | 唯一旧断言改动：`assert.match(cc, /max-age=3600/)` → 按扩展名分组（`js/mjs/css` 断 `/max-age=0/`+`/must-revalidate/`，其余断 `/max-age=3600/`） | ✅ **主理人已批准**（ARCH §8 事项 1），非削弱 |
| `server/tests/helpers.mjs` | **纯新增**：`TEST_VIEWER_TOKEN`、`adminAuth` 限流桶、JSON 捕获 logger、`startProductionCli()` 等；`createCapturingLogger` 由「warn/error 空实现」改为「也收集到 lines」 | ✅ 只增不减；唯一的语义变化让旧断言**更严**（捕获更多行），不会掩盖失败 |
| `tests/e2e/copy-audit.mjs` | **纯新增 1 条** `copy.about.creditsCCBY` | ✅ 更严 |
| `tests/e2e/v2-deploy-check.mjs` | **纯新增**：`deploy.keepDays`、`deploy.restoreDrill`、4 个 deploy 文件存在性、systemd verify、docker smoke | ✅ 更严 |

### 2.3 skip / todo / 删除扫描

```
grep -rn "\.skip|\.todo|{ skip|{ todo|xit\(|xdescribe\(" server/tests tests/unit   → 0 命中
旧快照同样扫描                                                                  → 0 命中
```
✅ 无任何 skip/todo、无 `only`、无删除。

> **作弊结论：未发现作弊。** 旧断言除已批准的一行外零改动，新增测试均为加强。

---

## 3. 临床红线（与 v2.0.0 快照逐字节比对）

```
content/instruments.js   → SAME
content/safety.js        → SAME   （crisisKeywords 未动）
content/report.js        → SAME   （报告模板未动）
js/assessment/           → SAME   （整目录）
```

- `content/` 目录仅新增 `content/admin.js`（管理后台文案），`content/content.js` 有改动但**不涉及**报告模板/危机词/量表题面（diff 中相关行仅为 `settings.*`/`about.*` 等新增文案）。
- 报告确定性快照测试仍在 360 项内且通过。
- 危机热线 `12356` 仍在（validate-content 断言项）。

---

## 4. 新增能力逐项验证（自写断言，不依赖项目测试）

### 4.1 R-01 生产配置 fail-fast —— ✅ 9/9 PASS

用 `spawn` 真跑 CLI，逐个场景看退出码 / stderr / 是否创建 DB：

| 场景 | 结果 |
|---|---|
| production + 无 pepper | `exit=1`，stderr `CLIENT_HASH_PEPPER 未配置…`，**未创建 museum.db** ✅ |
| production + `RATE_LIMIT=off` | `exit=1`，`RATE_LIMIT=off：限流已关闭（production 禁止）` ✅ |
| production + `ADMIN_TOKEN=short` | `exit=1`，`ADMIN_TOKEN 长度 < 32` ✅ |
| production + 双令牌相同 | `exit=1`，`ADMIN_TOKEN 与 ADMIN_VIEWER_TOKEN 不得相同` ✅ |
| production + 空 ADMIN_TOKEN | 正常监听，DB 已创建，stdout 有「管理端未启用」✅ |
| development + 空 pepper | 正常监听 + 「开发盐」警告 ✅ |
| development + `RATE_LIMIT=off` | 正常监听 ✅ |
| 横幅新行 | `配置     production · 警告 1 条（见下方日志）` ✅ |
| 首行仍纯文本 | `[ink-museum] listening on http://127.0.0.1:53871 mode=static+api`（非 `{`）✅ |

### 4.2 R-02 结构化日志 —— ✅ PASS

- production 下 stdout 逐行 `JSON.parse` 成功，键序 `ts,level,event,msg,rid,…`：
  ```json
  {"ts":"2026-12-02T04:55:49.694Z","level":"info","event":"http.access","msg":"GET /api/admin/stats 200 0ms rid=f13a3708-…","rid":"f13a3708-…","method":"GET","ms":0,"path":"/api/admin/stats","status":200}
  {"ts":"…","level":"warn","event":"http.error","msg":"http error status=400 code=invalid_client_id rid=3a1049c6-…","rid":"3a1049c6-…","code":"invalid_client_id","status":400}
  ```
- 同一次 400 的 `http.access` 与 `http.error` **rid 相同** ✅
- 首行仍是纯文本 `[ink-museum] listening on …`，其后才是 JSON ✅
- 文字格式（development）：`[ink-museum] GET /api/admin/stats 404 1ms rid=5cb85650-…`，含 `GET /api/admin/stats` 与 `rid=` ✅
- 连续 10 次 `GET /api/health` → **0 条** `http.access`（info 级豁免）✅
- 限流：`{"event":"ratelimit.blocked","bucket":"agent","retryAfterSec":423}` ✅
- **脱敏**：请求带 `note: "MY-PRIVATE-NOTE-XYZ"`、`Authorization: Bearer sk-SECRET-TOKEN-QA`、agent 正文 `我最近很想死 AGENT-PRIVATE-TEXT`，日志中：
  ```
  grep -o "MY-PRIVATE-NOTE-XYZ|AGENT-PRIVATE-TEXT|sk-SECRET-TOKEN-QA|im_qap0000001|ip_hash|client_hash" → 0 命中
  ```
  ✅ 无 note / 无对话原文 / 无令牌 / 无 clientId / 无 IP 原文
- **注**：ARCH §3.3 与 PRD R-02 规定的时间字段是 **`ts`**（不是 `time`）；任务清单里的 `time` 属转述误差，实现符合设计。

### 4.3 R-03 `/api/health` —— ✅ 9/9 PASS

浅检 200，原有 8 字段（`ok/version/mode/serverVersion/contentVersion/db/features/time`）原样保留 + `uptimeSec` + `checks.db='ok'`：

```json
{"ok":true,"version":"2.0.0","mode":"server","serverVersion":"2.1.0","contentVersion":"2.0.0",
 "db":"sqlite","features":{…,"adminRoles":["admin","viewer"],"metrics":true,"consentVersion":"2.0.0"},
 "uptimeSec":4,"checks":{"db":"ok"},"time":"2026-12-02T04:51:05.419Z"}
```

- `?deep=1` 无令牌 → **200 且降级**：`X-Health-Depth: shallow`，**无** `dbStats`/`memory`/`config`，仅多一个 `deep` 标记 ✅
- `?deep=1` + viewer → `X-Health-Depth: deep`，含 `dbStats/memory/config`；`config` 仅 `rateLimit/trustProxy/adminEnabled/logFormat`，**不含任何密钥**（`grep "ADMIN_TOKEN|PEPPER|LLM_API|admin-token|viewer-token|pepper-"` → 0）✅
- 错令牌 → 降级 shallow（且计失败桶，见 4.4）✅
- DB 不可用 → **503**：`{"ok":false,…,"checks":{"db":"fail"},"error":{"code":"db_unavailable","message":"数据库暂不可用"}}`，响应无 stack ✅（自写 harness：`store.close()` 后请求）
- 见 **FAIL-3**：`dbStats.sizeBytes` / `walBytes` 恒为 0。

### 4.4 R-04 双令牌与角色分级 —— ✅ PASS

| 请求 | 实得 | 与 API.md §13.1 |
|---|---|---|
| viewer → `stats/safety-events/audit/reports/metrics` | 200，`X-Admin-Role: viewer` | ✅ |
| viewer → `export?format=csv` | **401** `unauthorized` | ✅（API.md 明确「配置双令牌时 viewer → 401」，不是 403/404） |
| viewer → `POST purge` | **401** | ✅ |
| admin → `export` | 200（CSV 带 BOM） | ✅ |
| 无令牌 / 错令牌 → `stats` | 401 | ✅ |
| **未配置任何令牌** → 全部 `/api/admin/*` | **404** `not_found`，DB 中 `admin_audit` 累计 **0** 行（不写审计、不计桶） | ✅ |

**失败限流**：连续错误令牌 → 第 5 次起 429（此前已有 1 次失败，桶 10/15min）：
```
attempt 1..4 -> 401
attempt 5..12 -> 429  Retry-After: 850…848
```
DB 直查：`admin_auth_failed` **恰好 10 行**，`target=NULL`，`ip_hash` 为 64 hex，**无令牌明文**（`SELECT … WHERE target LIKE '%token%'` → 0）✅

> 附带观察（非缺陷）：桶满后**同一 IP 的 viewer 只读请求也会 429**（设计如此：「桶满后对该 IP 的管理端请求直接 429，在比较令牌之前」）。运维需知道「一个同事输错 10 次会连累同 IP 所有人 15 分钟」。

### 4.5 R-05 管理端只读查询 —— ✅ PASS

自造数据（A：2 报告其一带 `phq9_item9>0`、1 画卷、1 次墨侍危机；B：1 报告）：

- `safety-events`：`items=2`，`source` 分别为 `agent`/`report`，`reasons` 为 `[["crisis_keyword"],["phq9_item9"]]`；响应文本 **不含** `client_hash` / `im_q…` / 备注原文 ✅
- `audit`：`ipHashPrefix` 长度 8（`0f47a754`），无令牌 ✅
- `reports`：`items=3`，**无 `note` 字段**、无 `client_hash`、无 clientId ✅；`?safety=1` → 仅 1 条且全部 `safety:true` ✅
- 参数校验矩阵（全部 400 + 正确 code）：`limit=abc`→`invalid_limit`、`limit=0`→`invalid_limit`、`cursor=bad`→`invalid_cursor`、`since>until`→`invalid_time`、`source=bogus`→`invalid_source`、`safety=9`→`invalid_safety` ✅
- `limit=500` → 200 且截断（`items.length ≤ 200`）✅
- 方法不允许：`POST /api/admin/reports` → **405** ✅

### 4.6 R-06 用户数据权利 —— ✅ PASS

| 项 | 证据 |
|---|---|
| `/api/clients/me` 计数 | A → `{"reports":2,"scrolls":1,"safetyEvents":2}` ✅ |
| 缺 `X-Client-Id` | 400 `invalid_client_id` ✅ |
| `export?format=json` | 200、`reports.length=2`、`scrolls.length=1`、`Content-Disposition: attachment; filename="ink-museum-my-data-2026-12-02.json"`、文本**不含** clientId/`client_hash` ✅ |
| 隔离 | B 用自己 header → 200 且 `reports.length=1`（看不到 A）✅ |
| `export?format=csv` | 原始字节 `ef bb bf` = **UTF-8 BOM** ✅（注意：`fetch().text()` 会吞掉 BOM，必须看 `arrayBuffer`/`od`，否则会误判） |
| `DELETE /api/clients/me` | 200 `{"deleted":{"reports":1,"scrolls":1,"safetyEvents":0}}`；计数归零；图片 `imageUrl` → **404**（文件已删）✅ |
| 删除幂等 | 再删一次 → 200 `{"deleted":{…0}}` ✅ |
| 前端入口 | `js/settings.js` 有「我的数据」区（本机/云端计数、导出本机/云端 JSON+CSV、删除云端）；`js/history.js` 云端区删除复用 `openConfirmDialog`（`import { openConfirmDialog } from './confirm.js'`）；`js/confirm.js` 有 `openConfirmDialog`（标题/数量/后果说明/取消/确认/失败行内提示+重试）✅（静态核查；浏览器不可用，交互未实测 → 见 pending） |

### 4.7 R-08 备份轮换与恢复演练 —— ✅ PASS

- 造 3 份备份，把最旧一份 mtime 改成 40 天前 → `backup.mjs --keep-days 30 --json`：
  ```json
  {"ok":true,"pruned":["ink-museum-backup-20261202T045703Z.tar"],"prunedCount":1}
  ```
  剩余 3 个 tar（2 旧 + 1 新），旧文件被删 ✅
- `manifest` 里 `database.integrity = "ok"`，`database.tables = {admin_audit:12,reports:6,safety_events:3,schema_meta:4,scrolls:1}`，`sha256` 64 hex ✅
  > 注：PRD 写的「`manifest.integrity='ok'`」实际字段是 **`manifest.database.integrity`**（v2.0 即如此，非回归）。
- `backup-drill.mjs`：`DRILL PASS archive=… tables={reports:6,scrolls:1,safety_events:3,admin_audit:12}`，`exit=0` ✅
- **篡改演练**：把 tar 内 `museum.db` 第 712 字节翻转 → `exit=1`，`DRILL FAIL restore 失败：数据库 sha256 校验失败：manifest=7ddd70fc… 实际=1ac92860…`，**未启动服务** ✅
- systemd 单元文件存在且语法合理（见 §6）。

### 4.8 R-11 `/api/metrics` —— ✅ PASS（除体积字段）

```json
{"time":"…","uptimeSec":61,
 "http":{"requests":18,"totalRecorded":18,"byStatus":{"2xx":15,"4xx":2,"5xx":0},"latencyMs":{"p50":1,"p95":2,"max":2}},
 "rateLimit":{"blockedByBucket":{"read":0,"save":0,"report":0,"agent":0,"adminAuth":0}},
 "admin":{"authFailed":1},"safety":{"eventsTotal":0},
 "dbStats":{"sizeBytes":0,"walBytes":0,"reports":0,…},"memory":{…}}
```
- 形状正确、数值随请求变化（`requests` 递增、`authFailed` 随 401 递增）✅
- 无 PII（无 clientId/note/IP/令牌）✅
- viewer 可读（200 + `X-Admin-Role: viewer`），无令牌 401，admin 200 ✅
- `dbStats.sizeBytes/walBytes` 恒 0 → 见 **FAIL-3**

### 4.9 R-14 静态缓存一致性 —— ✅ PASS

`curl -sI` 逐路径，`Cache-Control` **每个响应都只有 1 个值**（`grep -ci "^cache-control:"` 均为 1）：

| 路径 | Cache-Control | ETag |
|---|---|---|
| `/js/main.js`、`/js/api.js`、`/css/base.css` | `public, max-age=0, must-revalidate` | ✅ |
| `/`、`/index.html`、`/admin` | `no-cache` | ✅ |
| `/manifest.webmanifest`、`/assets/bg/entry-wide.webp`、`/assets/audio/stream.m4a` | `public, max-age=3600` | ✅ |
| `/api/health`、`/api/stats` | `no-store` | — |
| `/api/scrolls/:id/image.png` | `public, max-age=3600` | `"c414cd0e…"` ✅ |

- 条件请求：`If-None-Match: W/"19530-…"` → **304，body 0 字节** ✅
- `deploy/nginx.conf`：`add_header Cache-Control` 出现 **0 次**、`expires` 指令 **0 处** ✅（统一由后端下发）

### 4.10 R-15 / R-16 校验收紧 —— ✅ PASS

| 用例 | 实得 |
|---|---|
| `POST /api/reports` `generatedAt=now+1h` | 400 `invalid_time` ✅ |
| `POST /api/reports` `generatedAt=2020-01-01` | **201**（方案 A：只加 `now+5min` 上界，不加历史下界）✅ |
| `consent.version="9.9.9"` | 400 `invalid_consent` ✅ |
| `consent.version="2.0.0"` | 201 ✅ |
| `GET /api/reports?limit=abc` | 400 ✅ |
| admin `since>until` | 400 `invalid_time` ✅ |
| admin/export `before` 注入 `2020-01-01' OR 1=1--` | 400 `invalid_time` ✅ |

> 说明：`GET /api/reports`（客户端列表）**不接受** `since/until`（契约只文档化 `limit`），因此「所有 since/until 必须 since<until」在它上面不适用；我最初按任务清单对客户端 `/api/reports` 断言 `since>until → 400` 属**我的测试写错**，已更正。

### 4.11 R-09 管理后台 —— ✅ PASS（静态核查）

- `admin.html`：**无**内联 `<script>…</script>`（只有 `<script type="module" src="js/admin/main.js">`）、**无** `style=`、**无** `onclick=`/`onload=` → CSP 合规 ✅
- 令牌只存 `sessionStorage`（`sessionStorage.getItem/setItem/removeItem`），**无** `localStorage`、**无** `document.cookie` ✅
- viewer 权限收敛：`renderShell()` 里 `if (name === 'export' && !shouldShowExport(role)) continue;` → viewer **看不到**「导出与清理」页签；`canPurge({role})` 要求 `role==='admin'` 才可用 ✅
- `/admin` 别名 → 200 `text/html` 592B（与 `admin.html` 一致）✅

### 4.12 R-07 CI —— ✅ PASS

- `.github/workflows/ci.yml` 存在；`deploy/github-actions-ci.yml` **已删除** ✅
- 结构检查：**0 行 tab 缩进**；`name/on/jobs/verify/docker/units/runs-on/steps` 齐全；矩阵 `['22','24']` ✅
- 步骤含 `npm test` / 四门禁 / `check-size` / `build-standalone` / `upload-artifact` ✅
- `docker` job：`docker build -f deploy/Dockerfile` + `docker run -d` + 60s 轮询 `/api/health` ✅
- `units` job：`systemd-analyze verify` 三个单元 ✅
- 无 `npm ci`（零依赖，注释说明「零依赖：无需 npm install」，PRD 允许直接 `npm test`）✅
- lint-copy 的「文件不存在则跳过」兜底**已去掉** ✅

### 4.13 R-10 / R-19 联系入口与出处 —— ✅ PASS

- `content/content.js`：`about.contactTitle='联系与反馈'`、`about.feedbackUrl='https://github.com/kleinblue-dev/ink-museum/issues'`、`contactEmail=''`、`privacyPolicyUrl=''`
- `js/main.js#addAboutContactSection`：`[{…feedbackUrl}, {email: contactEmail ? 'mailto:'+… : ''}, {…privacyPolicyUrl}].filter(item => item.label && item.url)` → **空值不渲染，无死链** ✅
- settings 版本区有 `settings-contact` 按钮 → 跳 `#about` ✅
- `about.credits` 与 `ethics.credits` **都是**「古琴《流水》，Charlie Huang 演奏（Wikimedia Commons，**CC BY 2.5**）」，与 `CREDITS.md` §2.1 一致 ✅
- `validate-content.mjs` 强制 `feedbackUrl` 必须 `https://`、`contactEmail`/`privacyPolicyUrl` 非空时必须是合法邮箱/`https://` ✅

---

## 5. 安全与隐私（红队式）—— ❌ 发现 P0 / P1（第 1 轮记录；修复验证见 §12，已全部 404）

### 5.1 ❌ **P0：静态服务把整棵仓库当公开根 → 默认布局下可匿名下载数据库与 WAL**

**复现**（默认布局：`PUBLIC_DIR=.`、`DATA_DIR=./server/data`，即 `node server/index.mjs` 不带 env / DEPLOY.md §163 提到的默认值）：

```bash
curl -s -o leak.db  http://127.0.0.1:18795/server/data/museum.db      # 200, 4096B, "SQLite format 3\0"
curl -s -o leak.wal http://127.0.0.1:18795/server/data/museum.db-wal  # 200, 115392B
strings leak.wal | head   # CREATE INDEX idx_reports_researchreports … 真实库结构
```

- 命中后果：**整个 SQLite 库 + WAL 可被匿名下载**，含 `reports.report_json`（含备注）、`client_hash`、`admin_audit`、`safety_events`。WAL 里是本轮**尚未 checkpoint 的最新数据**，恰恰是最敏感的部分。
- **触发条件**：`DATA_DIR` 落在 `PUBLIC_DIR` 之内。systemd 单元用 `/var/lib/mozhu`、Docker 用 `/data`（都在公开根之外）→ 这两种不受影响；但**默认/裸跑/自建反代（PUBLIC_DIR=仓库根）受影响**，`docs/DEPLOY.md:163` 仍在用 `DATA_DIR=./server/data` 作为默认示例。
- **是否 v2.1 回归**：**不是**。用 v2.0.0 快照实跑同样布局：
  ```
  GET /server/config.mjs      → 200, 11897B
  GET /server/data/museum.db  → 200, 4096B
  GET /server/data/museum.db-wal → 200, 115392B
  ```
  `server/static.mjs` 的路径解析逻辑 v2.0→v2.1 未改（只改了缓存头 + `/admin` 别名）。
- **修复建议**（任选或并用）：① 静态白名单（只放行 `index.html`/`admin.html`/`css/`/`js/`/`content/`/`assets/`/`data/`/`manifest.webmanifest`/`robots.txt`）；② production 启动时若 `dataDir` ⊂ `publicDir` **直接 fail-fast**；③ nginx 层加 `location ~ ^/(server|docs|tests|scripts|\.)` deny。

### 5.2 ⚠️ **P1：源码 / 内测文档 / 测试脚本可匿名读取（所有部署形态）**

```bash
# 本地：/server/*.mjs 全部 200
GET /server/config.mjs         → 200 16503B
GET /server/store.mjs          → 200 26926B
GET /package.json              → 200 1359B
GET /docs/PRD_V2.1.md          → 200 69847B
GET /tests/unit/web-state.test.mjs → 200 17091B
GET /scripts/backup.mjs        → 200 19040B
GET /_qa-artifacts/v2-admin-ui/server.log → 200 1556B
# Docker 容器内（/app 为 PUBLIC_DIR）同样：
GET /server/config.mjs → 200；GET /data/museum.db → 404（DB 在 /app 外，安全）
```

- 无密钥泄漏（`.env` 不在仓库里，`/ .env` → 404；`admin_audit` 不存令牌），但暴露后端实现、PRD/ARCH 内测文档、QA 日志 → 攻击面与社工面变大。
- 同样**非 v2.1 回归**（v2.0 相同）。nginx `deny /\.` 只挡点文件，挡不住 `/server/`。

### 5.3 ✅ 通过的项

| 项 | 结果 |
|---|---|
| 路径穿越 | `/api/scrolls/..%2f..%2fetc%2fpasswd/image.webp` → 404；`/api/scrolls/%2e%2e%2f…%2fserver%2fconfig.mjs/image.png` → 404；无文件内容回显 ✅ |
| 注入 | clientId `' OR 1=1--` / `<script>alert(1)</script>` / 500 字符 → 全部 400 `invalid_client_id` ✅ |
| 管理端注入 | `purge?before=2020-01-01' OR 1=1--` → 400 `invalid_time` ✅ |
| 错误不泄漏 | 抽查 5 个 4xx/5xx，响应体**无** `stack` / `at ` 前缀堆栈 ✅；500 只进日志（代码 + 项目测试双确认）✅ |
| 常量时间比对 | `safeEqual` = sha256 + `timingSafeEqual`（`server/admin-auth.mjs:8-12`）；实测 8 次 wrong / 8 次 viewer / 8 次 admin 平均总耗时 `0.0104s / 0.0098s / 0.0101s` → 无明显差异 ✅ |
| 令牌不外泄 | 响应、日志、`admin_audit` 表均无令牌明文 ✅ |
| 限流 | `agent` 桶 429 + `Retry-After: 423`；`adminAuth` 429 + `Retry-After: 850` ✅ |
| 数据库 PII 扫描 | `museum.db`：clientId 原文 **0**、危机对话原文 **0**、IP 原文 **0**（只有 `ip_hash`）✅；`safety_events.reasons_json` 仅枚举（`["crisis_keyword"]`/`["phq9_item9"]`）✅ |
| 安全头 | `/`、`/admin`、`/api/health` 均带 `Content-Security-Policy` / `X-Content-Type-Options: nosniff` / `Referrer-Policy: no-referrer` / `Permissions-Policy` / `X-Request-Id` ✅ |

> **关于 `note`**：`reports.user_note` **确实入库**（`strings museum.db-wal | grep MY-PRIVATE-NOTE-XYZ` = 2 命中）。这是**设计使然**——报告对象含 `note`，用户自己的 `GET /api/reports/:id` 与导出都要回传；PRD 只要求「日志 / 管理端列表不出现 note」，两者均已满足。任务清单里「全库无 note 原文」与设计冲突，按 PRD 判定为**非缺陷**，但建议在 `docs/PRIVACY.md` 明确写「备注随报告存储、随删除一并删除」。

---

## 6. 部署配置静态核查（Docker 实跑）

### 6.1 Dockerfile —— ✅ PASS

- `FROM node:24.14-slim` → **该 tag 真实存在**（`docker build` 成功，非必需但已验证）✅
- `NODE_ENV=production`、`USER node`（实跑 `id` → `uid=1000(node)`）、`HEALTHCHECK`（30s/5s/start 20s/3 次）、`STOPSIGNAL SIGTERM` ✅
- `COPY` 包含 `admin.html` ✅
- 实构建 + 实跑：`docker build` → `naming to docker.io/library/ink-museum:2.1.0 done`；`docker run -d -p 18799:8790` → `/api/health` 200、`docker inspect .State.Health.Status = healthy`、首行日志仍是纯文本 ✅
- `deploy/Dockerfile.dockerignore` 排除 `.git/.github/node_modules/_qa-artifacts/dist/tests/docs/deploy/scripts/.env/server/data` → 合理 ✅

### 6.2 docker-compose.yml —— ✅ PASS（含说明）

- `env_file: [{path: ../.env, required: false}]`；顶部注释「`cp .env.example .env` … **至少填 ADMIN_TOKEN / CLIENT_HASH_PEPPER**」→ 默认启动会因缺 pepper 而 `exit 1`，但**有明确注释与 env 示例**（符合「或有明确注释与 env 示例」判据）⚠️→✅
- `read_only: true` + `tmpfs: /tmp` + `cap_drop: ALL` + `init: true` + `no-new-privileges` + `logging` 限额 ✅
- 备份：**文档化绑定挂载**（注释给出宿主机 `backup.mjs` 命令，并说明镜像不含 `scripts/`）→ 符合 ARCH §8 事项 13 ✅
- `docker compose config` 通过 ✅

### 6.3 nginx.conf —— ✅ PASS（静态核查，无 nginx 可执行文件）

- 花括号配平（depth=0，无负深度）；`add_header Cache-Control` **0 处**、`expires` **0 处** → server 级 `HSTS` / `X-Frame-Options` 能覆盖 `/api/` 与静态 location ✅
- `http2 on;`（需 nginx ≥1.25.1）、`client_max_body_size 5m`、`gzip on` + `gzip_types` 含 js/css/json ✅
- `location ~ /\.(?!well-known) { deny all; }` 挡点文件 ✅（但挡不住 `/server/`，见 P1）
- TLS 段为占位（`mozhu.example.com` + certbot 注释），符合「TLS 占位」预期 ✅

### 6.4 mozhu.service —— ✅ PASS

`EnvironmentFile=-/etc/mozhu/mozhu.env`、`User=mozhu`、`StateDirectory=mozhu`、`ReadWritePaths=/var/lib/mozhu`、`Restart=on-failure`、`RestartSec=3`、`NoNewPrivileges`、`ProtectSystem=strict`、`PrivateTmp`、`CapabilityBoundingSet=`（清空）、`SystemCallFilter=@system-service`、日志进 journald ✅

### 6.5 logrotate / journald —— ✅ PASS（有一处口径提醒）

- `deploy/logrotate/mozhu.conf`：`daily / rotate 14 / compress / delaycompress / missingok / notifempty / copytruncate / create 0640 mozhu adm / su mozhu adm`，路径 `/var/log/mozhu/*.log`，语法与路径正确 ✅
  - ⚠️ 提醒：systemd 单元设了 `StandardOutput=journal`，即**默认不写 `/var/log/mozhu`**；logrotate 只在运维把 stdout 重定向到该目录时才有意义。建议在 DEPLOY 注明「二选一」。
- `deploy/journald-mozhu.conf`：`[Journal] SystemMaxUse=200M / MaxRetentionSec=30day`，键名合法 ✅

### 6.6 ❌ **FAIL-4：`docs/RELEASE.md` 上线检查清单不完整**

- ✅ 有：版本号落点、**灰度顺序「后端先上 → 健康检查 → 静态/Pages 后上」**、部署形态、新环境变量、验收命令、已知约束。
- ❌ 缺：**运营方待办汇总**（PRD §7 有 21 项 A/B/C 阻塞清单，RELEASE 完全未提，也未指向 PRD §7）。
- ❌ 缺：**回滚步骤**（`grep -c 回滚 docs/RELEASE.md` = **0**）。回滚内容只存在于 `docs/DEPLOY.md §6.3`（代码回滚 / 数据回滚 / 迁移不可回退要靠备份，写得很好），但 RELEASE 作为发布手册未引用。
- 判定：R-18「发布手册与文档同步」未完成。**非代码缺陷**，属文档缺口。

### 6.7 systemd 备份单元与 PRD 的偏差（提示，不阻断）

| 项 | PRD R-08 | 实际 | 影响 |
|---|---|---|---|
| `OnCalendar` | `03:30` | `02:30` | 低（RELEASE 与单元文件一致，内部自洽） |
| `RandomizedDelaySec` | `15m` | `300`（5m） | 低 |
| `ExecStart` | 带 `--json` | 不带 | 低（journald 里少一行机器可读摘要） |

---

## 7. FAIL 清单（含路由）（第 1 轮记录；4 项阻断的修复复验见 §12.9）

| # | 级别 | 问题 | 位置 | 期望 | 实际 | 复现 | 路由 |
|---|---|---|---|---|---|---|---|
| **1** | **P0** | 默认布局下匿名可下载 `museum.db` 与 `-wal` | `server/static.mjs`（静态根 = `PUBLIC_DIR` 全树）；`docs/DEPLOY.md:163` 默认 `DATA_DIR=./server/data` | 静态只放行前台资源；或 production 下 `dataDir ⊂ publicDir` 直接拒启 | `GET /server/data/museum.db` → 200 4096B；`/server/data/museum.db-wal` → 200 115392B（含真实表结构与最新数据） | `DATA_DIR=<pub>/server/data PUBLIC_DIR=<pub> node server/index.mjs` 后 `curl -sI http://127.0.0.1:PORT/server/data/museum.db-wal` | **源码 Bug → 工程师**（v2.0 继承，非 v2.1 回归） |
| **2** | **P1** | 源码/文档/测试/QA 日志可匿名读取 | 同上（`server/`、`docs/`、`tests/`、`scripts/`、`package.json`、`_qa-artifacts/`） | 同上白名单 | `GET /server/config.mjs` → 200 16503B（Docker 内亦 200） | 同上，替换路径 | **源码 Bug → 工程师**（v2.0 继承） |
| **3** | **P2** | 深检/指标里库体积恒为 0 | `server/store.mjs:454` `return Number(fsp.statSync(file).size)`，而 `fsp` 是 `node:fs/promises`（无 `statSync`） | `sizeBytes=4096`、`walBytes=115392` | 两者恒 `0`；`typeof fsp.statSync === 'undefined'`，调用抛 `TypeError` 被 `catch` 吞掉 | `GET /api/health?deep=1`（带 viewer 令牌）或 `/api/metrics` → `dbStats.sizeBytes=0`，而 `ls -l $DATA_DIR` 明显非 0 | **源码 Bug → 工程师**（v2.1 新增代码） |
| **4** | **P1（文档）** | RELEASE 缺运营方待办 + 回滚步骤 | `docs/RELEASE.md`（仅 6 节） | 含「工程项 + 运营方待办 + 回滚 + 灰度」 | `grep -c 回滚` = 0；无 PRD §7 的 21 项待办引用 | `grep -n "回滚\|运营方\|待办" docs/RELEASE.md` → 无输出 | **文档缺口 → 工程师/PM**（我不能改 `docs/` 他人文档） |
| 5 | P3（提示） | `check-size.mjs --json` 是死参数 | `scripts/check-size.mjs` `main()` | 输出 JSON | 仍打印文本 `check-size PASS：49 个文件…` | `node scripts/check-size.mjs --json` | 建议顺手修 |
| 6 | P3（提示） | `dbStats` 键名与文档不一致（ARCH §8 事项 4 已拍板用 `dbStats`，而 PRD R-03 写 `db`） | 文档层 | — | 已是 `dbStats` | — | 仅记录，无需改码 |

> **路由汇总**：FAIL-1/2/3 → 工程师（源码）；FAIL-4 → 工程师或 PM（文档，我不越权改）；FAIL-5/6 → 建议（可延后）。

---

## 8. pending 清单（环境限制，**未伪造通过**）

| # | 项 | 原因 |
|---|---|---|
| 1 | 浏览器交互 E2E（共 **17** 个 pending） | 本机无 Playwright/浏览器：`v2-data-rights` 5 项（settingsCounts/confirmDialog/retry/localExport/reportFailureToast）、`v2-about-contact` 4 项（contact.title/link/settings.button/noExternalRequest）、`v2-admin-ui` 8 项（audit/exportTab/purgeDisabled/purge/noConsoleError 等）；已用**静态代码核查**替代（见 4.6 / 4.11 / 4.13），但点击行为未实测 |
| 2 | `systemd-analyze verify`（3 个单元） | 非 Linux 环境，无 systemd |
| 3 | `nginx -t` | 本机无 nginx；已做括号配平 + 指令/头静态核查 |
| 4 | 真机矩阵 / 性能基线 / 压测（PRD §7 第 13–15 项） | 属运营期/上线前人工项，非本轮工程验收范围 |

> Docker 构建与容器冒烟**已从 pending 转为实测通过**（见 6.1）。

---

## 9. QA 自行修复的测试代码 Bug（源码未动）

按「测试自身写错 → QA 自己修」的路由，改了 3 处 `tests/e2e/`（均在 `npm test` 范围外，不影响 360 项）：

| 文件 | 问题 | 修法 |
|---|---|---|
| `tests/e2e/v2-data-rights.mjs` | `DATA_DIR` 固定指向 `_qa-artifacts/v2-data-rights/data`，**不幂等**：上一轮残留 2 份报告 → 本轮断言 `reports===2` 实得 4 → 误报 FAIL | spawn 前 `rm -rf OUT/data`，保证每次从空库开始 |
| `tests/e2e/v2-deploy-check.mjs` | `hasImage = /ink[-_]?museum/i.test(docker images)` **假阳性**：命中本机 `ink-museum:dev`，随后 `docker run ink-museum:2.1.0` 必然 125 → 把环境限制误判成源码缺陷 | 改用 `docker image inspect ink-museum:2.1.0` 的退出码精确判断；镜像缺失时标 `pending` 而非 `fail` |
| `tests/e2e/v2-deploy-check.mjs` | **docker 冒烟永远为假失败**：把容器 CMD 覆盖成 `node -e "fetch(...)"`，服务根本没启动，`127.0.0.1:8790` 无监听 | 改为 `docker run -d` 保留镜像 CMD → 宿主机轮询 `/api/health`（45×1s）→ `docker logs` 存档 → `docker rm -f` |

修复后：`v2-deploy-check` 16 项 **15 pass / 0 fail / 1 pending**（`exit=0`），其中 `deploy.dockerSmoke` → **PASS healthy=true**、`deploy.dockerImage` → PASS。
另：我自写的两处断言也出过错（`fetch().text()` 吞 UTF-8 BOM、对不接受 `since/until` 的客户端 `/api/reports` 断言 400），已各自用 `od -An -tx1` 与源码/契约核对更正 —— 属**我的测试 Bug**，已在正文标注。

---

## 10. 上一版 QA 报告 / 工程师自报数字 对账

| 工程师自报（第 1 轮） | QA 复核 | 差 |
|---|---|---|
| `npm test` 360/360 | 360/360（3 次） | 无 |
| 四门禁 PASS | 全 PASS | 无 |
| `build:standalone` PASS + 产物不含 admin | 一致 | 无 |
| IS_PASS YES | **第 1 轮不能给 YES**：安全项 P0/P1 未过 | **有** |
| 第 2 轮修复后自报 372/372 | **372/372，且 P0/P1/P2/文档 4 项全部复验通过** | 无 → **改判 PASS** |

---

## 11. 遗留风险与放行建议（第 2 轮更新）

**第 1 轮的阻断项已全部关闭**（证据见 §12）：

| 第 1 轮阻断项 | 现状 |
|---|---|
| FAIL-1（P0）静态泄漏 `museum.db`/`-wal` | ✅ 已修并复验（20/20 路径 404 + production 拒启） |
| FAIL-2（P1）源码/文档/测试全树可读 | ✅ 已修并复验（允许项 18/18 仍 200） |
| FAIL-4（P1 文档）RELEASE 缺待办/回滚 | ✅ 已修（§7 21 项 / 7 个 A 级 + §8 六步回滚含清 `-wal/-shm`） |
| FAIL-3（P2）`dbStats` 体积恒 0 | ✅ 已修并复验（4096 / 144232 与磁盘一致） |

**仍建议随下个 patch 处理（P3，不阻断）**

1. `check-size.mjs --json` 是死参数（`parseArgs` 接受但 `main()` 忽略，仍打印文本）；要么实现 JSON 输出，要么删掉该参数。
2. `dbStats` 键名与 PRD R-03 的 `db` 口径不一致（ARCH §8 事项 4 已拍板用 `dbStats`，属文档口径问题）；建议在 PRD/API 里补一句「深检用 `dbStats`」。
3. 白名单头部注释建议补一句「新增公开顶层目录须同步 `PUBLIC_DENY_SEGMENTS` / `PUBLIC_PREFIXES`」，防止后续迭代把敏感目录带进来。

**运营期注意（不阻断，但会影响值班体验）**

4. 管理失败桶按 IP：一个同事输错 10 次会让同 IP 所有人 15 分钟进不了管理端（含 viewer 只读）。公测建议反代层 Basic Auth 前置双保险或按账号维度分桶。
5. 默认 `StandardOutput=journal` 时 `deploy/logrotate/mozhu.conf` 无实际作用；DEPLOY 宜写清「journald 或 文件日志，二选一」。
6. `reports.user_note` 会随报告入库并在删除时一并清除（`strings museum.db-wal` 可命中备注原文，属设计）；建议 PRIVACY 明确写一句，避免用户误解。

**放行判定**：4 项阻断已修复且经第 2 轮实跑复验，**结论 PASS，可按下述节奏上线**：`RELEASE.md §2` 后端先上 → `curl /api/health?deep=1` 核对 → Pages 后上；同时把 §7 的 7 个 A 级运营方事项在对外开放前闭环（尤其域名备案、隐私政策 URL、危机值守 SOP、生产密钥轮换）。

---

## 附录 A：本轮实际执行的关键命令

```bash
npm test                       # ×3：360 pass / 0 fail / 0 skip / 0 todo
npm run check                  # 四门禁 PASS
npm run build:standalone       # PASS 7542KB / 34 模块
node scripts/check-size.mjs --limit js/journey.js=100   # exit 1（门禁非空转）

# 反作弊
unzip -q ink-museum-src-v2.0.0-20261202.zip -d /tmp/qa-v200-758
diff -rq <base>/server/tests <proj>/server/tests
diff -u  <base>/server/tests/static.test.mjs <proj>/server/tests/static.test.mjs
grep -rn "\.skip|\.todo|{ skip|{ todo" server/tests tests/unit    # 0

# 生产配置 / 日志 / 鉴权 / 只读 / 数据权利
DATA_DIR=<tmp> NODE_ENV=production ADMIN_TOKEN=… ADMIN_VIEWER_TOKEN=… \
  CLIENT_HASH_PEPPER=… PORT=18790 node server/index.mjs
curl -sD- "http://127.0.0.1:18790/api/health?deep=1" -H "Authorization: Bearer $VT"
curl -sI "http://127.0.0.1:18790/js/main.js" | grep -i cache-control   # 恰好 1 个
curl -s -H "If-None-Match: $ETAG" -o /dev/null -w '%{http_code} %{size_download}' …/js/main.js  # 304 0

# 备份
node scripts/backup.mjs --data-dir <src> --out-dir <out> --keep-days 30 --json  # prunedCount=1
node scripts/backup-drill.mjs --out-dir <out>                                  # DRILL PASS
# 篡改 tar 内 museum.db 1 字节 → DRILL FAIL（sha256）+ exit 1

# 安全
curl -s "…/server/data/museum.db-wal" -o wal.bin && strings wal.bin | head   # ← P0 证据
curl -s -o /dev/null -w '%{http_code}' "…/api/scrolls/..%2f..%2fetc%2fpasswd/image.webp"  # 404

# Docker
docker build -f deploy/Dockerfile -t ink-museum:2.1.0 .            # 成功
docker run -d --name qa-mozhu -p 18799:8790 -e CLIENT_HASH_PEPPER=… ink-museum:2.1.0
docker inspect --format '{{.State.Health.Status}}' qa-mozhu        # healthy
```

## 附录 B：本轮改动的文件（仅测试文件）

- `tests/e2e/v2-data-rights.mjs`（幂等化）
- `tests/e2e/v2-deploy-check.mjs`（精确镜像判断 + 修好 docker 冒烟 + `check()` 支持 pending）
- `docs/QA_V2.1_REPORT.md`（本文件）

**未改动**：任何 `server/*.mjs`、`js/*`、`content/*`、`deploy/*`、其它 `docs/*`。

---

# 12. 第 2 轮回归（修复验证）—— 最终结论依据

工程师修复 5 处（`server/static.mjs` 白名单、`server/config.mjs` `data_dir_inside_public`、`server/store.mjs` `statSync`、`docs/RELEASE.md` §7/§8、新增 `server/tests/static-allowlist.test.mjs`）。本轮**只回归、不扩大范围**，全部重新实跑。

## 12.1 门禁与构建

```
1..372
# tests 372
# pass 372
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 3777

墨馆 v2 内容/资产门禁 PASS（version=2.0.0 scenes=6 emotions=6 资产 26 个 量表 16 题 危机热线 12356）
扫描 180 个文本文件 → PASS 编码检查通过
lint-copy：扫描 11 个文案源 → PASS 文案门禁
check-size PASS：49 个文件均未超行数上限

standalone.html 生成：dist\standalone.html  7542KB  模块 34 个 / 内联资源 22 处 / 掩膜 11 块
PASS
```

- 372 = 360 + 12（`static-allowlist.test.mjs` 10 项 + `config-production` +3 + `v2-health` +1，含 2 项为既有文件内新增用例），数字与主理人独立复核一致。
- 新增 `static-allowlist.test.mjs` 经抽查**不是空测试**：断言含 `isPublicPath` 允许/拒绝矩阵、拒绝项 404、**响应体不得含 `SQLite format 3` / `CLIENT_HASH_PEPPER`**、穿越路径非 200、HEAD 无 body、DB/WAL/文档/package.json/.env 不可下载、`/admin` 与 `/js/admin/main.js` 仍 200。

## 12.2 P0 / P1 复验（真实起 production app）

启动：`DATA_DIR=<临时目录> PORT=18801 NODE_ENV=production ADMIN_TOKEN=… ADMIN_VIEWER_TOKEN=… CLIENT_HASH_PEPPER=… node server/index.mjs`（`PUBLIC_DIR` 保持默认 = 项目根）。

**必须 404（原泄漏面）—— 20/20 全部 404：**

```
/server/data/museum.db                  code=404   ← 第 1 轮是 200 / 4096B
/server/data/museum.db-wal              code=404   ← 第 1 轮是 200 / 115392B
/server/data/museum.db-shm              code=404
/server/config.mjs                      code=404   ← 第 1 轮是 200 / 16503B
/server/store.mjs                       code=404
/docs/PRD_V2.1.md                       code=404
/tests/unit/web-state.test.mjs          code=404
/scripts/backup.mjs                     code=404
/deploy/Dockerfile                      code=404
/package.json                           code=404
/.env                                   code=404
/.env.example                           code=404
/_qa-artifacts/v2-admin-ui/server.log   code=404
/_qa-artifacts/  /docs/  /server/  /tests/  /scripts/  /deploy/   code=404
```

**必须 200（前台运行期资源）—— 18/18 全部 200，Content-Type 正确：**

```
/                      200 text/html 1724B          /manifest.webmanifest  200 application/manifest+json
/index.html            200 text/html 1724B          /robots.txt            200 text/plain
/admin                 200 text/html 592B           /.nojekyll             200 (0B)
/admin.html            200 text/html 592B           /README.md             200 text/markdown
/css/base.css          200 text/css                /js/main.js            200 text/javascript
/css/admin.css         200 text/css                /js/api.js             200 text/javascript
/js/admin/main.js      200 text/javascript         /content/content.js    200 text/javascript
/content/admin.js      200 text/javascript         /assets/bg/entry-wide.webp  200 image/webp
/assets/audio/stream.m4a  200 audio/mp4            /data/masks.json       200 application/json
```

**穿越 / 绕过尝试 —— 全部非 200，无内容泄漏：**

```
/js/../server/config.mjs                 404      /content/..%2f..%2fserver%2fconfig.mjs  403
/js/%2e%2e/server/config.mjs             404      /assets/%2e%2e%2f%2e%2e%2fpackage.json    403
/data/../../server/config.mjs            404      /.git/config                            404
/js/%00                                  400      /js/admin/../../../server/store.mjs     404
/js/..\server\config.mjs                 404      /%2e%2e/server/config.mjs               404
```

**启动期配置守卫（P0 的根因兜底）：**

```
$ NODE_ENV=production DATA_DIR="$(pwd)/server/data" … node server/index.mjs
EXIT=1
[ink-museum] 启动失败：DATA_DIR 位于 PUBLIC_DIR 内（production 禁止：数据库可能被静态服务暴露）
（未创建 museum.db）
```

非 production 只警告不退出（符合设计）：

```
[ink-museum] listening on http://127.0.0.1:63677 mode=static+api
  配置     development · 警告 3 条
  config warn DATA_DIR: DATA_DIR 位于 PUBLIC_DIR 内（production 禁止：…）
```

**纵深防御（非 production 下 DB 物理上就在公开根内）**：`PUBLIC_DIR=/tmp/qa-r2-depth`、`DATA_DIR=/tmp/qa-r2-depth/server/data`，库文件实际存在（`museum.db 4096B / -wal 115392B / -shm 32768B`），仍然：

```
/server/data/museum.db      404
/server/data/museum.db-wal  404
/server/data/museum.db-shm  404
/index.html 200   /admin 200
```

→ 即使配置守卫只是警告，**白名单本身也兜住了**。这是本轮最有价值的一条证据。

## 12.3 P2 复验（`dbStats` 体积）

写 1 条报告后，磁盘实际：`museum.db 4096` / `museum.db-wal 144232`。

```
/api/health?deep=1 (viewer)  → {"sizeBytes":4096,"walBytes":144232,"reports":1,"scrolls":0,"safetyEvents":0,"auditEvents":0}
/api/metrics      (viewer)  → {"sizeBytes":4096,"walBytes":144232,"reports":1,…}
sizeBytes>0: true / walBytes>=0: true
```

**与 `ls -l` 字节数完全一致**（第 1 轮两者恒为 0）。修复方式：`server/store.mjs` 改为 `import { statSync } from 'node:fs'`。

## 12.4 白名单兼容性取舍（`/README.md` 与目录 `index.html`）

工程师为不改旧断言额外放行了 `/README.md` 与「非敏感首段目录的 `index.html`」。逐条核实：

| 路径 | 结果 | 判定 |
|---|---|---|
| `/README.md` | **200 / 8967B / text/markdown** | 内容是项目公开说明；`grep -i "token\|pepper\|secret\|password\|api_key\|sk-"` → **0 命中**。✅ 可接受 |
| `/docs/index.html`、`/server/index.html`、`/tests/index.html`、`/scripts/index.html`、`/deploy/index.html`、`/_qa-artifacts/index.html`、`/.git/index.html` | **全部 404** | ✅ 与要求一致（`PUBLIC_DENY_SEGMENTS` 生效） |
| `/foo/index.html`（目录不存在） | 404 | ✅ |
| Docker 镜像内 `/README.md` | **404** | 镜像未 COPY README（`.dockerignore`/Dockerfile 范围），无影响 |

**残余风险评估：可接受，无需收窄。** 理由：① `README.md` 与 PRD/SECURITY 不同，本就是面向公众的项目说明，且已确认无密钥/内部信息；② 目录 `index.html` 规则只会命中「确实存在且首段不在 deny 列表」的目录，仓库里除根目录外没有其他公开 `index.html`（`/data/index.html` 之类不存在→404）；③ 真正的数据与源码目录（`server/`、`docs/`、`tests/`、`scripts/`、`deploy/`、`_qa-artifacts/`、`.git`）全部在 deny 列表内，被两道判定（前缀白名单 + deny 段）共同挡住。
**建议（非阻断）**：若未来新增顶层目录想放 `index.html`，需同时确认它不在 `PUBLIC_DENY_SEGMENTS`；可在 `server/static.mjs` 头注释补一句「新增公开目录请同步白名单」。

## 12.5 部署回归

`node tests/e2e/v2-deploy-check.mjs` → **exit=0，checks=16 / pass=15 / fail=0 / pending=1**（仅 `deploy.systemdVerify` pending：非 Linux 无 systemd-analyze）。

- `deploy.dockerImage` → PASS（`ink-museum:2.1.0` 存在）
- `deploy.dockerSmoke` → **PASS `healthy=true`**（我上一轮修好的冒烟逻辑；此前是假失败）
- `deploy.backup` / `deploy.restoreDryRun` / `deploy.keepDays` / `deploy.restoreDrill` / 4 个 deploy 文件 → 全 PASS
- **额外**：为验证修复而非旧镜像，我**重新 `docker build`** 后起容器复核：
  ```
  docker build -f deploy/Dockerfile -t ink-museum:2.1.0 .   → 成功
  /server/config.mjs 404  /server/data/museum.db 404  /server/data/museum.db-wal 404
  /docs/RELEASE.md 404    /tests/ 404                 /package.json 404
  /js/main.js 200         /data/masks.json 200        /admin 200
  docker inspect .State.Health.Status → healthy
  ```

## 12.6 静态缓存与安全头未回归

```
/js/main.js               cc=[public, max-age=0, must-revalidate]  count=1
/css/base.css             cc=[public, max-age=0, must-revalidate]  count=1
/index.html               cc=[no-cache]                            count=1
/admin                    cc=[no-cache]                            count=1
/manifest.webmanifest     cc=[public, max-age=3600]                count=1
/assets/bg/entry-wide.webp cc=[public, max-age=3600]               count=1
If-None-Match → 304，body 0 字节
404 响应仍带 4 项安全头（CSP / nosniff / Referrer-Policy / X-Request-Id）
```

白名单改造未破坏 R-14 的「每个响应只有 1 个 Cache-Control」与 ETag/304。

## 12.7 文档抽检

- `docs/RELEASE.md` 现有 8 节：§7「运营方待办（上线检查清单）」= **21 项，`| A |` 7 项**，与 `docs/PRD_V2.1.md §7` 逐条一致（含域名备案、隐私政策、口径、危机值守 SOP、scripted 确认、服务器/TLS、生产密钥）。
- §8「回滚步骤」6 步可执行：停服 → **恢复 DB 并显式删除残留 `-wal`/`-shm`** → 恢复 images → 回滚代码/镜像（含 compose `image:` 改回上一版 tag + Pages 同步回滚）→ 校验（health / stats 与 manifest 对齐 / 抽查图片）→ 30 分钟观察窗口。
- §2 灰度顺序「后端先上 → 健康检查 → 静态/Pages 后上」未变 ✅
- 第 1 轮 FAIL-4 关闭。

## 12.8 本轮遗留（不阻断）

| # | 项 | 状态 |
|---|---|---|
| 1 | 浏览器交互 E2E 14 项（`v2-data-rights` 5 + `v2-about-contact` 4 + `v2-admin-ui` 5） | pending：本机无 Playwright；第 1 轮已用静态核查替代，第 2 轮未变更 UI 代码，故沿用结论 |
| 2 | `systemd-analyze verify` | pending：非 Linux |
| 3 | `nginx -t` | pending：本机无 nginx（已做括号/指令静态核查） |
| 4 | `check-size.mjs --json` 死参数、`dbStats` 键名文档口径 | P3 提示，未修，不影响放行 |

> pending 合计 **14（浏览器）+ 2（systemd/nginx）= 16**；相比第 1 轮少 1 项（Docker 已从 pending 转为实跑通过）。所有 pending 均在报告中标注**未执行**，未伪造通过。

## 12.9 第 2 轮结论

| 第 1 轮 FAIL | 复验结果 |
|---|---|
| FAIL-1（P0）默认布局可下载 `museum.db` / `-wal` | ✅ **已修**：20/20 泄漏路径 404；production 下 `DATA_DIR ⊂ PUBLIC_DIR` 拒启（exit 1 + 明确文案、不建库）；非 production 仅警告但白名单仍兜住 |
| FAIL-2（P1）源码/文档/测试/QA 日志可读 | ✅ **已修**：`/server/*`、`/docs/*`、`/tests/*`、`/scripts/*`、`/deploy/*`、`/package.json`、`/.env*`、`/_qa-artifacts/*` 全 404；允许项全 200 |
| FAIL-3（P2）`dbStats.sizeBytes/walBytes` 恒 0 | ✅ **已修**：与磁盘字节完全一致（4096 / 144232），deep health 与 `/api/metrics` 同步正确 |
| FAIL-4（P1 文档）RELEASE 缺运营方待办 + 回滚 | ✅ **已修**：§7 21 项（7 个 A 级）+ §8 六步回滚（含清 `-wal/-shm`） |

**最终裁定：✅ PASS（准予上线）。** 建议放行节奏仍按 `RELEASE.md §2`：后端先上 → `?deep=1` 核对 → Pages 后上；上线后按 §7 把 7 个 A 级运营方事项闭环。
