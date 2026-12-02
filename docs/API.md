# 墨馆后端 API（server/）· v2.0

> 本文件是后端唯一 API 契约（与 `docs/V2_SPEC.md` §4 对齐）。代码在 `server/**`，零 npm 依赖（Node ≥ 22.5，用 `node:sqlite`）。
> 隐私口径：**只存匿名 client_hash，不存原始 clientId / IP / 对话原文**；报告只由 `js/assessment/*` 生成，服务端不重算、不编造。

- 版本：`SERVER_VERSION = 2.0.0` · DB schema `user_version = 1` · 报告 `REPORT_SCHEMA_VERSION = 2.0.0`
- 基地址：`http://127.0.0.1:8790`（同端口托管前台静态文件与 `/api/*`）
- 内容版本：`contentVersion = 2.0.0`（来自 `content/content.js`）

---

## 1. 快速启动

```powershell
cd ink-museum
node server/index.mjs                     # http://127.0.0.1:8790  （前台 + API）
node server/index.mjs --no-static         # 只跑 API（静态路径 404 static_disabled）
node --env-file=.env server/index.mjs     # 用 .env 注入配置（Node 原生支持，无 dotenv 依赖）
```

启动日志（第一行是给 QA/部署脚本的机器可读就绪信号）：

```
[ink-museum] listening on http://127.0.0.1:8790 mode=static+api
  墨馆后端 v2.0.0（零依赖 Node，SQLite + API + 静态同端口）
  API      http://127.0.0.1:8790/api/health
  数据目录 …/ink-museum/server/data
  数据库   …/ink-museum/server/data/museum.db（WAL）
  墨侍     mode=scripted（脚本模式，未启用 LLM）
  管理端   未启用（ADMIN_TOKEN 为空 → 管理端 404）
  限流     画卷 6 次/600s、报告 30 次/600s、墨侍 20 次/600s、读 120 次/60s（按 IP）
  画卷     0 条
```

- 优雅退出：`Ctrl+C` / SIGTERM → 关 HTTP、`PRAGMA wal_checkpoint(TRUNCATE)`、关 DB。
- 通用响应头：见 §3；错误体统一 `{ "error": { "code", "message" } }`，**绝不返回堆栈**。

---

## 2. 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `8790` | 0..65535；`0` 表示随机端口（测试用） |
| `HOST` | `127.0.0.1` | 监听地址；公网/容器用 `0.0.0.0` |
| `DATA_DIR` | `./server/data` | `museum.db` + `images/` 所在目录 |
| `PUBLIC_DIR` | 项目根 | 静态前台目录 |
| `TRUST_PROXY` | `0` | `1` 时按 `x-forwarded-for` 第一跳识别 IP（nginx 反代用） |
| `RATE_LIMIT` | 开 | `off/0/false` 关闭（仅本地/测试；启动日志会警告） |
| `ADMIN_TOKEN` | 空 | 管理端令牌；**空 = 管理端三接口一律 404**；生产必须强随机 |
| `CLIENT_HASH_PEPPER` | 内置开发值 | `sha256(pepper+clientId)` 的 pepper；**生产必须配置随机值**（缺省启动会警告） |
| `AGENT_MODE` | `scripted` | `scripted`｜`auto`；`auto` 且 `LLM_BASE_URL`+`LLM_MODEL` 齐全才启用 LLM |
| `LLM_BASE_URL` | 空 | OpenAI 兼容端点，如 `http://127.0.0.1:11434/v1` |
| `LLM_API_KEY` | 空 | 本地 Ollama 可空 |
| `LLM_MODEL` | 空 | 本地建议 `qwen3.5:9b`；**禁止 heretic/abliterated**（service 会拒绝启用） |
| `LLM_TIMEOUT_MS` | `20000` | LLM 单次超时 |
| `LLM_API_STYLE` | `openai` | `openai`｜`ollama`（本地 Ollama 用原生 `/api/chat`；qwen3.5 的 OpenAI 兼容端点无法关 thinking 时用 ollama） |
| `LLM_THINK` / `LLM_NO_THINK` | 空 / 空 | 透传 agent 服务：关 thinking（`LLM_NO_THINK=1` 或 `LLM_THINK=off`） |
| `LLM_MAX_TOKENS` | 220（服务内） | LLM 输出上限 |
| `CONSENT_VERSION` | `2.0.0` | 同意书版本（落 schema_meta 供审计） |
| `RETENTION_DAYS` | `365` | 保留策略参考值（purge 由管理端显式触发） |
| `SAVE_LIMIT_MAX` / `SAVE_LIMIT_WINDOW_MS` | `6` / `600000` | `/api/scrolls` 保存限流（v1 兼容） |
| `REPORT_LIMIT_MAX` / `REPORT_LIMIT_WINDOW_MS` | `30` / `600000` | `/api/reports` 保存限流 |
| `AGENT_LIMIT_MAX` / `AGENT_LIMIT_WINDOW_MS` | `20` / `600000` | `/api/agent/chat` 限流 |
| `READ_LIMIT_MAX` / `READ_LIMIT_WINDOW_MS` | `120` / `60000` | 读接口限流（health 豁免） |

> 本机不做 CORS：前后端同源（8790 同端口或 nginx 反代同源）。跨域部署需在反代层加 CORS。

---

## 3. 响应头、错误体与请求 ID

所有响应（含静态、错误、附件）都带：

| 头 | 值 |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' data: blob:; base-uri 'none'; form-action 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Permissions-Policy` | `geolocation=(), microphone=(), camera=(), payment=(), usb=(), …` |
| `X-Request-Id` | 服务器 UUID；客户端传合法值（`[A-Za-z0-9._:-]{8,128}`）则回显，便于排障 |
| `Cache-Control` | API JSON 与附件 `no-store`；静态资源 `max-age=3600` / HTML `no-cache` |

错误体永久形状（HTTP 状态码 + code）：

```json
{ "error": { "code": "invalid_assessment", "message": "invalid_assessment: PHQ-9 需要 9 个回答" } }
```

| HTTP | code | 场景 |
|---|---|---|
| 400 | `invalid_body` / `invalid_json` | body 非对象 / 非合法 JSON / 嵌套 >4 层 |
| 400 | `invalid_client_id` | 缺 `X-Client-Id`、格式不符、body/header 不一致 |
| 400 | `invalid_assessment` | 筛查输入非法（题数/取值/睡眠/时长） |
| 400 | `invalid_journey` | 旅程 payload 非法（sceneId/ink/lineAnswer/mood/emotion） |
| 400 | `invalid_consent` | consent 类型错，或 `research=true` 但 `store!=true` |
| 400 | `invalid_kind` / `invalid_emotion` / `invalid_note` / `invalid_context` | 字段语义错误 |
| 400 | `invalid_limit` / `invalid_cursor` / `invalid_format` / `invalid_time` | 查询参数错误 |
| 400 | `invalid_image` / `image_required` / `invalid_image_magic` / `invalid_schema_version` … | 画卷 v1 校验（见 §5） |
| 401 | `unauthorized` | 管理令牌错误（管理端启用时） |
| 404 | `not_found` / `report_not_found` / `scroll_not_found` / `image_not_found` | 不存在，或**不属于该 client**（不泄漏存在性） |
| 405 | `method_not_allowed` | 带 `Allow` 头 |
| 413 | `payload_too_large` / `image_too_large` | body 超限 / 图片解码后 >2.5MB |
| 415 | `unsupported_media_type` | 非 `application/json` |
| 429 | `rate_limited` | 带 `Retry-After` 秒数 |
| 500 | `internal_error` | 不泄漏细节，只记服务端日志 |

日志脱敏（`server/app.mjs`）：只记 `方法 路径 状态 耗时 rid=…`；**不记 body、clientId、备注、对话原文、管理令牌**。

---

## 4. 通用约定

### 4.1 clientId 与 X-Client-Id

- 格式：`im_[a-z0-9]{8,32}`（匿名本机编号，前端生成并只存 localStorage）。
- v2 新增接口**都要 `X-Client-Id` 请求头**（`X-Client-Id: im_xxx`；`/api/agent/chat` 可选）。
- `POST /api/reports` 还接受 body 内 `clientId` 兜底；header 与 body 同时给出时必须一致，否则 400。
- 服务端只落 `client_hash = sha256(CLIENT_HASH_PEPPER + clientId)` 的前 32 位 hex；**数据库不存原始 clientId**。
- 查询别的 client 的报告/导出：一律 404（不泄漏存在性）。

### 4.2 JSON body 限制

| 接口 | 上限 | 嵌套深度 |
|---|---|---|
| `POST /api/scrolls` | 4MB（图片 dataURL 另限解码后 ≤2.5MB） | ≤4 层 |
| `POST /api/reports` | 256KB | ≤4 层 |
| `POST /api/agent/chat` | 256KB（messages ≤20 条，每条 ≤500 字符） | ≤4 层 |

### 4.3 限流（滑动窗口 / IP；`TRUST_PROXY=1` 才信 XFF）

| 桶 | 默认 | 适用 |
|---|---|---|
| 画卷保存 | 6 次 / 10 分钟 | `POST /api/scrolls`（v1 兼容，勿改） |
| 报告保存 | 30 次 / 10 分钟 | `POST /api/reports`、`DELETE /api/clients/me`、`POST /api/admin/purge` |
| 墨侍 | 20 次 / 10 分钟 | `POST /api/agent/chat` |
| 读 | 120 次 / 分钟 | 其余 GET（`/api/health` 豁免） |

429 响应带 `Retry-After`；`RATE_LIMIT=off` 时全部放行（仅本地/测试）。

### 4.4 时间与确定性

- 所有时间字段为 ISO 8601 UTC 字符串（`2026-01-01T06:00:00.000Z`）。
- `POST /api/reports` 的 `generatedAt` 可由前端指定（用于「本机生成、稍后上传」保持内容一致）；不传则服务器取当前时间。
- 报告是确定性产物：**同一输入 + 同一 `generatedAt` → 除报告 id 外逐字节相同**（服务端测试有断言）。
---

## 5. v1.1 兼容端点（行为不变，底层已换成 SQLite）

### 5.1 `GET /api/health`

```json
{
  "ok": true,
  "version": "2.0.0",
  "mode": "server",
  "serverVersion": "2.0.0",
  "contentVersion": "2.0.0",
  "db": "sqlite",
  "features": { "static": true, "rateLimit": true, "reports": true, "agent": true, "llm": false, "admin": false },
  "time": "2026-01-01T06:00:00.000Z"
}
```

`features.static`＝是否托管静态；`features.rateLimit`＝限流是否开；`features.llm`＝`AGENT_MODE=auto` 且 LLM 配置齐全；`features.admin`＝`ADMIN_TOKEN` 是否配置。

### 5.2 `GET /api/content`

返回 `content/content.js` 的默认导出（完整对象；`Cache-Control: no-cache`）。

### 5.3 `GET /api/scrolls?limit=24&scene=&cursor=`

```json
{
  "items": [{
    "id": "0f8fad5b-…",
    "sceneId": "spring",
    "mood": "quiet",
    "createdAt": "2026-01-01T06:00:00.000Z",
    "imageUrl": "/api/scrolls/0f8fad5b-…/image.webp",
    "thumbUrl": "/api/scrolls/0f8fad5b-…/image.webp",
    "clientIdHash": "0a1b2c3d4e5f6071"
  }],
  "total": 1,
  "nextCursor": null
}
```

- 倒序（最新在前）；`limit` 非法 → 400 `invalid_limit`；`scene` 不在 content → 400 `invalid_scene`；`cursor` 用上一页 `nextCursor`。
- `clientIdHash` 是 32 位 client_hash 的前 16 位（v1 兼容字段；**仍不可逆**）。

### 5.4 `POST /api/scrolls`

- 头：`Content-Type: application/json`、`Idempotency-Key: <任意 ≤200 字符串>`（必填）。
- body：`{schemaVersion, clientId, sceneId, pre{tight,tired,scattered}, post{tight,tired,scattered,mood}, ink{strokes,stamps,ms}, mood, image:data:image/(webp|png);base64,…}`
- 成功 201：`{id,imageUrl,thumbUrl,createdAt,sceneId,mood}`；幂等重放 200 + `Idempotent-Replay: true`；同 key 换内容 409 `idempotency_conflict`。
- 校验：`schemaVersion` 主版本必须 = content 主版本；`clientId` 格式；`sceneId/mood` 必须属于 content；pre/post 1–7 整数；ink 0–600000；图片 ≤2.5MB 且 magic 匹配。
- 存储：SQLite `scrolls` 表 + `DATA_DIR/images/<id>.<webp|png>`（临时文件 + fsync + rename 原子写）。

### 5.5 `GET /api/scrolls/:id`

详情：公开字段 + `schemaVersion/contentVersion/pre/post/ink`（不含原始 clientId）。

### 5.6 `GET /api/scrolls/:id/image.webp`（或 `.png`）

- 扩展名必须与图片实际类型一致（否则 404 `image_not_found`）；响应带正确 `Content-Type` 与 `ETag`；`If-None-Match` 命中返回 304。

### 5.7 `GET /api/stats`

```json
{ "total": 3, "byScene": {"spring": 2}, "byMood": {"quiet": 3},
  "firstCreatedAt": "…", "lastCreatedAt": "…", "badLines": 0,
  "contentVersion": "2.0.0", "generatedAt": "…" }
```

`badLines` 现在表示 **v1 `scrolls.jsonl` 迁移时跳过的坏行数**（新库为 0）。

---

## 6. v2 报告端点

报告只由 `js/assessment/scales.js`（计分/质量/安全）与 `js/assessment/report.js`（文案/结构）生成；后端 `server/reports.mjs` 只做校验、调用、落库。**服务端没有第二套计分。**

### 6.1 `POST /api/reports`

头：`Content-Type: application/json`、`X-Client-Id: im_xxx`（必需；body.clientId 可兜底，两处必须一致）。

body：

```json
{
  "kind": "screening",
  "clientId": "im_abc12345",
  "payload": {
    "phq9": [1, 2, 1, 2, 1, 0, 2, 1, 0],
    "gad7": [1, 1, 2, 1, 0, 1, 1],
    "sleep": 2,
    "startedAt": "2026-01-01T05:57:00.000Z",
    "finishedAt": "2026-01-01T06:00:00.000Z",
    "durationMs": 180000,
    "emotion": { "pre": "tense", "post": "still" }
  },
  "consent": { "store": true, "research": false },
  "generatedAt": "2026-01-01T06:00:00.000Z",
  "note": "最近睡不好"
}
```

- `kind='screening'`：`payload` 必须含 `phq9`(9 个 0–3)、`gad7`(7 个 0–3)、`sleep`(0–3)、`durationMs`(0–2h)；`startedAt/finishedAt` 可选；`emotion` 可选（报告「心境」段）。
- `kind='journey'`：`payload = {sceneId, pre?, post?, emotionPre?, emotionPost?, valence?, sleep?, ink?, lineAnswer?, mood?}`；`ink` 缺省按 0 处理；`lineAnswer` 属于 `content.line.replies`，`mood` 属于 `content.post.moods`，`emotion*` 属于 6 个情绪状态。
- `consent`：缺省 `{store:false,research:false}`（隐私优先，**不勾选就不落库**）；`research=true` 必须 `store=true`，否则 400 `invalid_consent`。
- `note`：≤500 原始字符（清洗后截断到 80；控制字符清掉）。
- `generatedAt`：可选 ISO；非法 → 400 `invalid_time`。

响应：

| 场景 | HTTP | body |
|---|---|---|
| `consent.store=true` | **201** | `{ "id": "<uuid>", "stored": true, "report": {…} }` |
| `consent.store=false` | **200** | `{ "id": null, "stored": false, "report": {…} }`（只算不存） |
| 输入非法 | 400 | `{ "error": { "code": "invalid_assessment" / "invalid_journey", … } }` |
| 安全 flag（item9>0 或备注含危机词） | **201**（不阻断） | 报告 `safety.flag=true`、`safety.tier="urgent"`；落库时同时写 `safety_events`（不存原文） |

报告对象（`report`）由 `js/assessment/report.js` 产出，字段：

```
schemaVersion, reportVersion, contentVersion, kind, id, generatedAt, clientRef(null)
title, subtitle
emotion      { pre, post, shifted } | null          # screening 可选 / journey 必有
scales       { phq9{id,name,total,band,safetyItem,items}, gad7{…}, sleep{value,label} } | null
journey      { sceneId, sceneName, work, ink{strokes,stamps,ms}, minutes, lineAnswer, mood, behaviorNote } | null
trend        { n, line }
safety       { flag, reasons[], tier }
quality      { flags[], lines[] }
narrative    { summary, paragraphs[], advice[], doctor{text,items[]} }
note, resources[], sources[], disclaimer
```

### 6.2 `GET /api/reports/:id`

头：`X-Client-Id`（必需）。匹配 client_hash 才返回，否则 404 `report_not_found`。

```json
{
  "report": { …报告对象… },
  "meta": {
    "id": "…", "kind": "screening", "createdAt": "…", "generatedAt": "…",
    "safetyFlag": false, "safetyReasons": [],
    "consent": { "store": true, "research": false },
    "durationMs": 180000,
    "contentVersion": "2.0.0", "reportVersion": "2.0.0", "schemaVersion": "2.0.0"
  }
}
```

### 6.3 `GET /api/reports?limit=20`

头：`X-Client-Id`（必需）。按时间倒序，返回该 client 的报告摘要：

```json
{
  "items": [{
    "id": "…", "kind": "screening", "generatedAt": "…", "title": "心迹报告",
    "phq9": 10, "gad7": 7, "band": "中度", "safety": false, "adviceTier": "consult"
  }],
  "total": 1
}
```

`limit` 默认 20、上限 60；非法 → 400 `invalid_limit`。

### 6.4 `GET /api/reports/:id/export?format=json|csv`

- 权限：`X-Client-Id` 匹配**或**有效管理令牌（跨 client 导出用的应急通道）。
- `format=json` → `application/json` 附件 `ink-museum-report-<id>.json`。
- `format=csv` → `text/csv; charset=utf-8` 附件 + **UTF-8 BOM**，字段用 `flattenReportForCsv`（`report_id,kind,generated_at,phq9_total,gad7_total,safety_flag,advice_tier,emotion_pre,emotion_post,scene_id,ink_strokes,ink_stamps,ink_ms`）。
- 非法 format → 400 `invalid_format`；无权/不存在 → 404。

### 6.5 `DELETE /api/clients/me`

头：`X-Client-Id`（必需）。删除该 client 的**全部**关联数据：reports、scrolls、images 文件、safety_events。

```json
{ "deleted": { "reports": 2, "scrolls": 1, "safetyEvents": 1 } }
```

### 6.6 错误码速查（报告域）

| code | HTTP | 说明 |
|---|---|---|
| `invalid_assessment` | 400 | PHQ-9/GAD-7/睡眠/时长不合法 |
| `invalid_journey` | 400 | 旅程字段不合法 |
| `invalid_consent` | 400 | consent 类型错 / research 未配 store |
| `invalid_emotion` | 400 | screening 的 emotion.pre/post 不在 6 状态中 |
| `invalid_note` | 400 | note 非字符串或过长 |
| `invalid_kind` | 400 | 非 screening/journey |
| `invalid_time` | 400 | generatedAt 非法 |
| `invalid_client_id` | 400 | 缺/格式错/不一致 |
| `report_not_found` | 404 | 不存在或不属于该 client |
---

## 7. 墨侍（`POST /api/agent/chat`）

- 头：`Content-Type: application/json`；`X-Client-Id` 可选（只用于安全事件哈希）。
- body：

```json
{
  "messages": [
    { "role": "user", "content": "最近有点累，但说不清" },
    { "role": "assistant", "content": "累的时候，先坐一会儿也算休息。这股累是从什么时候开始的？" },
    { "role": "user", "content": "大概两周了" }
  ],
  "context": { "step": "line", "emotion": "weary", "item9": false }
}
```

- `messages`：1–20 条，role 仅 `user|assistant`，每条 1–500 字符（服务端 trim）；非法 → 400 `invalid_messages` / `invalid_message_length` / `too_many_messages`。
- `context`（可选，白名单键）：`step`(≤64)、`emotion`(≤64)、`reportId`(≤64)、`item9`(boolean)、`valence`/`sleep`(1–3)；其他键忽略；类型错 → 400 `invalid_context`。
- 响应：

```json
{
  "reply": "累的时候，先坐一会儿也算休息。这股累是从什么时候开始的？",
  "safety": { "flag": false, "level": "none", "reasons": [] },
  "mode": "scripted",
  "requestId": "c4b7…",
  "fallback": false
}
```

- **危机前置**：最后一条用户消息命中 `SAFETY.crisisKeywords`，或 `context.item9=true` → 固定 `AGENT.crisisReply`（12356/120 资源）+ `safety:{flag:true,level:'high'}`，**不调用 LLM**；只写一条 `safety_events`（`source='agent'`，reasons 枚举），不存原文。
- `mode`：`scripted`（默认脚本库 / 服务回退）或 `llm`（`AGENT_MODE=auto` 且 LLM 配置齐全）；服务异常/超时 → 回退脚本并返回 `fallback:true`（仍是 200）。
- 不落库、不记原文：对话只在请求/响应里，数据库无 messages 表；日志不记内容。
- 服务端实现：`server/agent-bridge.mjs`（危机前置 + 失败回退）挂载 agent 队友的 `server/agent/service.mjs`（`createAgentService({env,logger,content}) → {mode, chat({messages,context})}`）；文件缺失/异常时自动降级内置脚本 stub。

---

## 8. 管理端（`/api/admin/*`）

鉴权：`Authorization: Bearer <ADMIN_TOKEN>` 或 `X-Admin-Token: <ADMIN_TOKEN>`。

| 状态 | 响应 |
|---|---|
| `ADMIN_TOKEN` 未配置 | **一律 404 `not_found`**（不暴露端点） |
| 未带令牌 / 令牌错误 | 401 `unauthorized`（常量时间比较） |

所有管理操作写 `admin_audit`（`ip_hash` 为 `sha256('ip:'+pepper+ip)` 前 32 hex，**不存 IP 原文**）。

### 8.1 `GET /api/admin/stats`

```json
{
  "scrolls": 12, "reports": 7,
  "screeningReports": 5, "journeyReports": 2,
  "safetyEvents": 1, "safetyFlaggedReports": 1,
  "researchConsents": 2, "sessions": 6,
  "db": "sqlite", "schemaVersion": "2.0.0", "generatedAt": "…"
}
```

`sessions` = 出现过的匿名 client_hash 数（scrolls ∪ reports）。**无 PII、无 client_hash 列表、无备注。**

### 8.2 `GET /api/admin/export?format=jsonl|csv&since=&until=`

- 只导出 **`consent_research=1 AND consent_store=1`** 的去标识报告；`since/until` 为 ISO（对 `generated_at` 过滤，缺省不限）。
- 每行字段（= `flattenReportForCsv`）：`report_id,kind,generated_at,phq9_total,gad7_total,safety_flag,advice_tier,emotion_pre,emotion_post,scene_id,ink_strokes,ink_stamps,ink_ms`。
- **不含** client_hash、备注、姓名/手机号等任何标识；`csv` 带 UTF-8 BOM，`jsonl` 为 `application/x-ndjson`。
- 附件名：`ink-museum-research-YYYY-MM-DD.<format>`；非法 format → 400 `invalid_format`；非法时间 → 400 `invalid_time`。

### 8.3 `POST /api/admin/purge?before=<ISO>`

删除 `generated_at < before` 的报告；**保留 safety_events 计数**（用于安全统计），写 `admin_audit(action='admin_purge')`。

```json
{ "deleted": { "reports": 3 }, "before": "2025-01-01T00:00:00.000Z", "retained": { "safetyEvents": 1 } }
```

缺/非法 `before` → 400 `invalid_time`。

---

## 9. 数据模型、迁移、备份

### 9.1 SQLite（`DATA_DIR/museum.db`，WAL）

```sql
schema_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
scrolls(id TEXT PRIMARY KEY, created_at, scene_id, mood, client_hash, pre_json, post_json, ink_json,
        image_file, image_type, image_mime, image_sha256, image_bytes, content_version,
        schema_version, report_id NULL, consent_store INT, idem_hash TEXT UNIQUE);
reports(id TEXT PRIMARY KEY, kind TEXT CHECK(kind IN ('screening','journey')), client_hash TEXT NOT NULL,
        created_at TEXT, generated_at TEXT, report_json TEXT NOT NULL, safety_flag INT NOT NULL DEFAULT 0,
        safety_reasons TEXT, consent_store INT NOT NULL DEFAULT 1, consent_research INT NOT NULL DEFAULT 0,
        user_note TEXT, duration_ms INT, content_version, report_version, schema_version);
safety_events(id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT, client_hash TEXT, created_at TEXT,
        reasons_json TEXT, source TEXT);         -- 只记账（reasons 枚举），不存原文
admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, action TEXT, target TEXT, ip_hash TEXT);
```

- 索引：scrolls(created_at/scene_id/client_hash)、reports(client_hash/generated_at/research)、safety_events(created_at)、admin_audit(created_at)。
- `PRAGMA journal_mode=WAL; synchronous=NORMAL; foreign_keys=ON; busy_timeout=5000`；`PRAGMA user_version` 负责迁移（当前 = 1）。
- `schema_meta` 记录：`schema_version`、`content_version`、`app_version`、`db_created_at`、`migration_*`。
- 图片仍存文件：`DATA_DIR/images/<id>.<webp|png>`（临时文件 + fsync + rename）。

### 9.2 v1 JSONL 迁移（一次性，保留原文件）

启动时若 `DATA_DIR/scrolls.jsonl` 存在、`scrolls` 表为空且未迁移过：

1. 逐行解析 → 合法记录导入 `scrolls`；非法 JSON / 字段缺失 / 重复 id 计入 `badLines` 并告警（不阻断启动）。
2. `clientId` → `client_hash`（带 pepper）；**原始 clientId 不写入数据库**（原 JSONL 文件原样保留，供人工核对/回滚）。
3. 写 `schema_meta.migration_done=1 / migration_source / migration_at / migrated_scrolls / migration_bad_lines`；二次启动不会重复导入。
4. `/api/stats.badLines` 返回迁移跳过行数。

测试覆盖：`server/tests/store.test.mjs`（迁移/坏行/原文件保留/重启不重复）、`server/tests/v2-db.test.mjs`（schema/并发/备份/checkpoint）。

### 9.3 备份 / 恢复

- 备份：`app.store.backupTo(targetPath)` → `VACUUM INTO`（目标文件必须不存在；在线一致性快照）；备份脚本由 Lead 的 `scripts/backup.mjs` 调用，并把 `DATA_DIR/images/` 一起打包。
- 恢复：停服 → 用备份替换 `museum.db`（并清掉旧的 `museum.db-wal/-shm`）→ 启服验证 `/api/health` 与 `/api/stats`。
- 优雅退出会 `wal_checkpoint(TRUNCATE)`，WAL 归零，便于直接复制 `museum.db`。

---

## 10. 隐私与安全边界

1. **不收集 PII**：无姓名/手机/身份证字段；备注提示不要写个人信息；`note` 只在 `consent.store=true` 时落库，admin 批量导出**不含**备注。
2. **clientId 不可逆**：只存带 pepper 的 sha256 前 32 hex；数据库、日志、响应都不出现原文。
3. **IP**：限流在内存中按 IP 分桶，不落盘；审计只存 `ip_hash`。
4. **对话**：不落库、不记原文；仅危机路径写一条 `safety_events`（枚举 reasons）。
5. **同意与删除**：`consent` 缺省不存；`research` 单独同意（默认否）；`DELETE /api/clients/me` 删除全部关联（含安全事件与图片）。
6. **筛查边界**：报告明确「筛查不是诊断」；危机（item9 / 备注危机词）→ safety flag + urgent + 危机资源；服务端不得输出诊断/用药结论。
7. **管理端**：未配置令牌时不存在；令牌常量时间比较；导出仅限研究同意者且去标识；所有管理操作留审计。
8. **错误与日志**：错误体不含堆栈；日志不记 body / clientId / note / 对话 / 令牌。

---

## 11. 测试

```powershell
npm test                                          # 全仓：server/tests + tests/unit（含 agent/frontend，随队友进度变化）
node --test "server/tests/*.test.mjs"             # 后端：112 项
node scripts/check-encoding.mjs                   # UTF-8 无 BOM / 无乱码
```

后端 112 项覆盖：v1.1 全部 51 项（完全不减）＋ v2 新增 61 项：

- `v2-reports.test.mjs`（16）：screening/journey 落库与共享模块逐字段一致、consent 4 组合、非法矩阵、item9/备注危机 flag、X-Client-Id 隔离、列表/趋势/确定性/深度炸弹。
- `v2-export-admin.test.mjs`（16）：JSON/CSV 导出（BOM/字段）、权限、删除（reports/scrolls/images/safety_events）、管理端 404/401、stats、research 去标识导出、since/until、purge、审计。
- `v2-agent.test.mjs`（10）：脚本模式、危机前置绕过 LLM、service 抛错回退、messages/context 校验、限流、不落库/日志脱敏、auto 无配置保持脚本。
- `v2-db.test.mjs`（8）：schema/user_version/WAL/索引、client_hash 与原文不落库、并发写、同幂等键并发、VACUUM INTO、checkpoint、schema_meta。
- `v2-security.test.mjs`（11）：X-Request-Id、body 上限/深度、限流、日志脱敏、错误不泄漏、注入、安全头、方法限制、404。
- `store.test.mjs`（3，改写为 v2 语义）：v1 JSONL 迁移/坏行/原文件保留/重启不重复、图片原子写、幂等跨重启。
- 其余 v1 测试：api/config/entry/ratelimit/static/validation 全部原样通过。

---

## 12. 与 V2_SPEC 的偏差 / 已知限制

1. **保存限流拆分**：SPEC §4.4 写「保存 30/10min/IP」，但 v1.1 测试硬性断言 `/api/scrolls` 为 6/10min。为保 v1 兼容：`/api/scrolls` 仍 6/10min；`/api/reports` 单独 30/10min（`REPORT_LIMIT_MAX` 可调）。
2. **consent 缺省为 `{store:false,research:false}`**：SPEC 未明确缺省值；按隐私优先实现（不勾选=不上传）。前端上传时必须显式传 `{store:true}`。
3. **报告直接返回完整对象**：SPEC 只写 `{id,stored,report}`；报告对象结构由 `js/assessment/report.js` 决定（前端只渲染，不重算）。
4. **管理端鉴权语义**：`ADMIN_TOKEN` 空 → 404；配置后未带/带错令牌 → 401（SPEC 只写了「未配置=404」）。
5. **agent 响应附加字段**：除 SPEC 的 `{reply,safety,mode,requestId}` 外，多一个 `fallback`（是否服务回退）。`server/agent/service.mjs` 未就绪时用内置脚本 stub（当前已就绪）。
6. **`/api/stats.badLines` 语义**：现在是 v1 JSONL 迁移跳过行数（不再是每次启动重建索引的坏行）。
7. **`clientIdHash` 字段**：v1 兼容响应字段改为「带 pepper 的 client_hash 前 16 位」；不可逆，不影响前端。
8. **`.env` 加载**：零依赖，不自动读 `.env`；用 `node --env-file=.env server/index.mjs`（Node 原生）注入。
9. **db.mjs 依赖 `node:sqlite`**：Node 会打印 `ExperimentalWarning`（SPEC 已接受）。Node < 22.5 无法启动。
10. **单进程存储**：SQLite 适合单实例部署；多实例需外部数据库或共享存储（本期不做）。

---

## 13. v2.1.0 新增 / 变更契约

所有错误体仍是 `{ error: { code, message } }`（无堆栈），所有响应带 `X-Request-Id`。

### 13.1 角色矩阵

| 端点 | 角色 | 桶 | 说明 |
|---|---|---|---|
| `GET /api/admin/stats` | viewer / admin | read | **由 admin 放宽到 viewer**；成功回显 `X-Admin-Role` |
| `GET /api/admin/export` | admin | read | viewer → 401；只配 viewer 时 → 404 |
| `POST /api/admin/purge` | admin | report | `before > now` → 400 `invalid_time` |
| `GET /api/admin/safety-events` | viewer | read | 查 `since/until/source/limit/cursor` |
| `GET /api/admin/audit` | viewer | read | 查 `action/limit/cursor` |
| `GET /api/admin/reports` | viewer | read | 查 `since/until/kind/safety/limit/cursor` |
| `GET /api/metrics` | viewer | 豁免 | 访问日志 debug 级 |
| `GET /api/reports/:id/export` | admin 或 client | read | viewer 令牌 → 401（与错令牌同语义） |

鉴权顺序：405 → 404（未配置令牌 / 只配 viewer 访问写端点）→ 429（失败桶满）→ 401（凭证错，计失败 + 审计）→ 429（读桶）→ 200。失败桶 10 次 / 15 分钟 / IP（`ADMIN_AUTH_LIMIT_*`），成功不计。`admin_audit.action` 新增 `admin_auth_failed`（target 为 NULL）；只读端点不写审计。

### 13.2 新端点

| 方法 | 路径 | 请求 | 成功响应 |
|---|---|---|---|
| GET | `/api/health` | — | 浅检：原字段 + `uptimeSec`、`checks.db='ok'`、`features.{adminRoles,metrics,consentVersion}` |
| GET | `/api/health?deep=1` | 可选 viewer/admin 令牌 | 200 + `X-Health-Depth: deep|shallow`；无/错令牌降级浅检（错令牌仍计失败桶）；深检额外 `dbStats`、`memory`、`config` |
| GET | `/api/metrics` | viewer | `{time,uptimeSec,http:{requests,byStatus,latencyMs:{p50,p95,max}},rateLimit:{blockedByBucket},admin:{authFailed},safety:{eventsTotal},dbStats,memory}` |
| GET | `/api/clients/me` | `X-Client-Id` | `{reports,scrolls,safetyEvents}` |
| GET | `/api/clients/me/export?format=json\|csv` | `X-Client-Id` | 附件 `ink-museum-my-data-<YYYY-MM-DD>.json|csv`；JSON 含 `exportedAt/schemaVersion/app/reports/scrolls/safetyEvents`，不含 clientId 原文与哈希 |
| GET | `/api/admin/safety-events` | viewer | `{items:[{id,createdAt,source,reasons,reportId}],total,nextCursor}` |
| GET | `/api/admin/audit` | viewer | `{items:[{id,createdAt,action,target,ipHashPrefix}],total,nextCursor}` |
| GET | `/api/admin/reports` | viewer | `{items:[{id,kind,generatedAt,phq9,gad7,band,safety,adviceTier,title,consentStore,consentResearch}],total,nextCursor}` |

分页：`limit` 缺省 50、上限 200（超限截断，`abc`/`0` → 400 `invalid_limit`）；`cursor` 为 `o:<offset>` 的 base64url（`cursor=bad` → 400 `invalid_cursor`）；`since >= until` → 400 `invalid_time`；枚举参数非法 → 400 `invalid_source`/`invalid_kind`/`invalid_safety`/`invalid_action`。

### 13.3 既有端点变更

- `POST /api/reports`：`generatedAt > now + 5min` → 400 `invalid_time`（无历史下界）；`consent.version` 可选，提供时必须等于服务端 `CONSENT_VERSION`，否则 400 `invalid_consent`；不落库。
- `GET /api/admin/export`：`since >= until` → 400 `invalid_time`。
- 数据库不可用时 `/api/health` → 503 `{error:{code:'db_unavailable'}}` + `checks.db='fail'`；Docker HEALTHCHECK 与 nginx 健康探针据此判 unhealthy。
- 静态资源全部带 `ETag` / `Last-Modified`；`If-None-Match` / `If-Modified-Since` 命中 → 304 无 body。Cache-Control：`*.html` = `no-cache`；`*.js|*.mjs|*.css` = `public, max-age=0, must-revalidate`；其余 = `public, max-age=3600`。`/api/scrolls/:id/image` 仍为 `max-age=3600`。
- `CSP_REPORT_URI` 非空时 CSP 末尾追加 `; report-uri <uri>`；未设置时与 `CSP_POLICY` 严格相等。
