# 墨馆 v2.0 · 施工规格（唯一接口契约）

> 本文件是 v2.0 的唯一共享契约。代码以本文件为准；改契约先改本文件并通知全员。
> 版本：2.0.0 · 目标：在 v1.1（墨间 × 墨心 融合）上补齐老师提出的 5 项要求，并达到「可上线、可独立验收」的完整软件标准。
> 生产口径：**筛查不是诊断**；不做 MBTI；任何「准确率/治愈」承诺一律不允许出现在产品文案里。

---

## 0. 需求映射与诚实边界

| # | 老师要求 | v2.0 交付 | 诚实边界 |
|---|---|---|---|
| 1 | 进去之后有新手教程 | 首次进入 3 步教程（含一笔互动示范、跳过、重看），关键操作有一次性提示 | 教程可跳过；教程完成状态存本机 |
| 2 | 按用户情绪划分不同图片和色调 | 5 题心境检查 → 6 种情绪状态（沉郁/紧绷/疲惫/纷乱/明快/静水）；每种状态绑定 1 幅画 + 1 套色调；推荐墨境可换 | 这是「自评心境分型」，不是人格分类，也不做诊断 |
| 3 | 用后能给出准确心理报告，不用 MBTI，想与医院合作 | PHQ-9 + GAD-7 标准化筛查 + 睡眠影响 + 行为记录 → 可打印报告；历史趋势；结构化导出；医院合作材料与数据字典 | **只做到筛查级准确性**；临床诊断需医院合作、伦理审查与效度研究；报告明确「不是诊断」；不承诺准确率数值 |
| 4 | 完整软件、可上线部署 | 前端静态 Pages + 零依赖 Node 后端（SQLite）+ Docker/nginx/systemd + 备份 + CI + 隐私/安全文档 + 公网演示 | 正式公网服务需服务器/域名/备案与合规评估；本次交付可运行的全量代码与部署套件 |
| 5 | 心理智能体 + 高山流水白噪音 | 「墨侍」安全陪聊（脚本模式默认 + 可选 OpenAI 兼容 LLM）；2 条环境声（古琴《流水》真实录音 CC BY 2.5 + 自合成溪山） | 墨侍不是医生；危机关键词直接转介真人资源；默认不使用 abliterated/heretic 模型 |

**明确不做**：MBTI/人格二分测试、自动诊断、用药建议、替用户做医疗决定、未经同意的数据上传、把聊天记录上传云端（默认只存本机）。

---

## 1. 目录与写作用域

```
ink-museum/
├─ content/                  # Lead 唯一所有（所有文案/量表/情绪/报告模板）
│  ├─ content.js             # v2 主内容（展厅/文案/导航）
│  ├─ safety.js              # 边界、危机资源、禁语、危机词表
│  ├─ emotions.js            # 6 情绪状态 + 心境题 + 色调元数据
│  ├─ instruments.js         # PHQ-9 / GAD-7 / 睡眠 / 计分带 / 来源
│  ├─ report.js              # 报告文案模板 + 筛查 UI 文案
│  ├─ agent.js               # 墨侍人格/边界/脚本回复库/UI 文案
│  ├─ onboarding.js          # 新手教程文案
│  └─ audio.js               # 环境声曲目与播放文案
├─ js/assessment/            # Lead 所有（纯函数，浏览器+Node 共用）
│  ├─ emotion.js  scales.js  report.js
├─ js/agent/                 # agent 队友所有（浏览器+Node 共用）
│  └─ engine.js  client.js
├─ js/ink/                   # 保持 v1.1，不动
├─ index.html css/ js/       # frontend 所有（除 js/ink、js/agent、js/assessment）
├─ assets/                   # assets-audio 所有（新增 2 展厅 + 音频）
├─ server/                   # backend 所有（v2 DB + API + 测试）
│  └─ agent/                 # agent 队友所有（LLM 适配 + 服务端安全壳）
├─ tests/e2e/ _qa-artifacts/ # qa 所有
├─ docs/                     # SPEC=Lead；API=backend；QA_V2_REPORT=qa；其余=Lead
├─ deploy/ scripts/ .github/ # Lead
└─ package.json README.md CREDITS.md
```

**规矩**：只写自己作用域；不 `git commit/push`（Lead 统一）；不删别人文件；跨域改动先给 Lead 发消息。所有页面文案从 `content/` 取，禁止散落硬编码中文（极小的 aria-label 也尽量走 content）。

---

## 2. UX 动线（v2）

### 2.1 首页（enter）
- 保留 v1.1：一画入口（富春山居图）+ 标题「墨馆」+ 副题 + 主按钮「入馆」。
- 新增两个次入口：**「心迹」**（标准化筛查）、**「记录」**（历史报告/画卷）；角上：馆藏 · 关于 · 声。
- 首次进入（localStorage 无 `ink-museum.onboarded.v2`）自动弹新手教程；底部一行小字「第一次来？看一遍新手教程」。
- 声音开关：默认关；点开才播放（自动播放策略）；记住偏好。

### 2.2 墨馆动线（在 v1.1 上插入 mood 步）
```
enter → pre(紧/累/乱) → mood(心情 沉/平/明 + 昨夜睡眠 浅/中/沉) → scene(6 选 1，推荐高亮)
     → line → ink → post → reveal → journeyReport(浮层) / scroll 保存
```
- `pre`：仍 3 个滑杆；下一步按钮文案「看看心境」。
- `mood`：一屏两行选择（各 3 个词），选完点「看看墨境」；用 `classifyEmotion` 得到 6 状态之一；出现一句「合此刻的是「X」」。
- `scene`：6 张画卡（2×3 或横滚），推荐那张带朱砂小标「合此刻」；选中后应用该情绪的色调（`document.body.dataset.tone`），背景切到对应画作；用户可换任意一张，**色调始终跟随情绪**。
- `line/ink/post`：沿用 v1.1；`ink` 页保留墨块托盘。
- `post`：沿用 3 滑杆 + 四选一；下一步「收卷」。
- `reveal`：保留画卷预览/存馆藏/带走/再走一厅；新增 **「看这一程」**（打开 journey 报告浮层）与 **「做一次心迹筛查」**（进入筛查）。
- 会话状态 v2：`schemaVersion:'2.0.0'`，新增 `valence`、`sleep`、`emotionPre`、`emotionPost`、`tutorialVersion`、`reportId`、`journeyReport`（可选缓存）；刷新恢复逻辑沿用 v1.1（ink 后回 scene，提示墨已干）。

### 2.3 新手教程（onboarding）
- 3 步浮层（内容 `content/onboarding.js`）：
  1) 欢迎（墨馆是什么/不是诊断）；
  2) 三步（择境/落墨/收卷）+ 一张小纸面可拖一笔的互动示范（canvas 或 CSS 笔迹，不接入重引擎亦可）；
  3) 数据与声音（默认本机 + 可选开启声音）。
- 按钮：继续 / 跳过 / 开始；Esc 可跳过（等于跳过）；完成写 `localStorage['ink-museum.onboarded.v2']='2.0.0'`，并在 session 记 `tutorialVersion`。
- 可从「关于」重看（`?tutorial=1` 也可强制）；教程不得阻塞已看过教程的用户。

### 2.4 心迹筛查（screening）
- 入口：首页「心迹」；reveal 页「做一次心迹筛查」；关于/记录页也可进。
- 流程：介绍 → PHQ-9 九题 → GAD-7 七题 → 睡眠影响一题 → 备注（可空，≤80 字，禁止 PII 提示）→ 提交 → 报告。
- 一屏一题；4 个选项；可上一题；进度条 + 「第 i 题，共 16 题」；不允许缺题提交。
- 完成后：客户端立即用共享模块生成报告（local 模式）；server 模式下可点「保存到云端」上传（匿名编号），失败静默落本机。
- 报告浮层：见 §6。

### 2.5 记录（history）
- 列出本机（+ 云端，若 server 模式）报告：日期、类型、PHQ-9/GAD-7 分数与区间、安全标记、打开报告。
- 简单趋势：最近最多 12 次做成 SVG 折线（PHQ-9/GAD-7 两条），无外部图表库。
- 支持删除本机记录（含报告、画卷、对话、教程状态？教程状态单独保留）；云端删除需 server 模式并二次确认。

### 2.6 报告（report 浮层/独立路由）
- 两种：`journey`（墨迹报告，从 reveal 打开）与 `screening`（心迹报告）。
- 结构（自上而下）：
  1) 标题 + 生成时间 + 「筛查不是诊断」徽标；
  2) 心境（来时→此刻；情绪状态名与一句 summary）；
  3) 筛查分数卡（PHQ-9 / GAD-7：总分、区间、一句解释；睡眠影响）；
  4) 这一次的落墨（笔数/墨块/停留分钟；标注「只描述操作，不代表心理状态」）；
  5) 作答情况（质量提示）；
  6) 最近几次（趋势，若有）；
  7) 接下来（分级建议）；
  8) 安全提醒（仅 safety.flag 时；危机资源）；
  9) 如果去看医生（报告编号/时间/分数/备注 + 打印提示）；
  10) 量表与边界 + 免责声明 + 来源。
- 按钮：打印 / 存为 PDF（`window.print()` + print.css）、导出 JSON、复制摘要、关闭。
- 报告数据只由 `js/assessment/report.js` 生成；前端只渲染，不重算。

### 2.7 墨侍（心理智能体）
- 入口：首页右下浮动「墨侍」按钮；`line` 页可 summon；报告页「和墨侍聊聊」；关于页说明。
- UI：右侧/底部抽屉（桌面右侧 360px，移动底部全宽）；标题「墨侍」+ 边界一行；消息气泡（用户右、墨侍左）；3 个快捷句；输入框（≤500 字）+ 发送；底部「对话只留本机，不上传」。
- 行为：一次只问一个问题；≤2 句；不诊断/不用药/不承诺疗效；危机输入直接固定安全回复 + 资源卡片，并停止 LLM。
- 模式：local 模式用 `js/agent/engine.js` 脚本引擎；server 模式调 `/api/agent/chat`（可接 LLM，失败回退脚本）。首次回复明确「我是程序，不是医生」。
- 对话保存在 `localStorage['ink-museum.agent.v1']`（最多 40 条，可清空）；服务端不落库。
- 埋点：仅本地记 `safety` 计数（不上报内容）。

### 2.8 声音
- 两条环境声：`高山流水`（古琴《流水》真实录音 + 极轻溪流）、`溪山`（自合成水+风），90 秒无缝循环，AAC (.m4a) 96kbps，`<audio loop>` 播放。
- 控件：首页/全局角标「声」开关；设置浮层可选曲目、音量、关闭；首次开启后淡入 1.2s；切曲交叉淡出；页面隐藏可暂停（可选）。
- 不支持音频时静默隐藏，不报错；遵循 reduced-motion/省流量：预加载仅用户点击后。

---

## 3. 内容与共享模块契约

### 3.1 content/safety.js（已写）
导出 `SAFETY`：`boundary`、`crisis`（12356/120/110）、`forbiddenClaims[]`、`referralTopics[]`、`piiKeys[]`、`crisisKeywords[]`、`resources[]`；`DISCLAIMER`。

### 3.2 content/emotions.js（已写）
`MOOD_CHECK`（valence 1 沉/2 平/3 明；sleep 1 浅/2 中/3 沉）；`EMOTIONS[6]`（id/name/label/sceneId/toneId/toneName/line/summary/agentLead）；`EMOTION_FALLBACK`；`TONES[6]`。

### 3.3 content/instruments.js（已写）
`SCALE_OPTIONS`、`PHQ9`、`GAD7`（items/options/bands/safetyItemIndex/citation/license）、`SLEEP_ITEM`、`ASSESSMENT`（version/quality 阈值/bandsByAdvice/sources/disclaimer）。**条目与计分带不得改写**；改必须同步测试与申明。

### 3.4 content/report.js（已写）
`REPORT`（模板/段落/建议/来源）、`SCREENING_UI`（筛查与报告 UI 文案）。

### 3.5 content/agent.js（已写）
`AGENT`（name/role/intro/boundaries/openingByStep/scripted 15 类/quickPrompts/ui/crisisReply）。

### 3.6 content/onboarding.js / content/audio.js（已写）
`ONBOARDING.steps[3]`；`AUDIO.tracks[2]` + labels + credit。

### 3.7 js/assessment/emotion.js（已写）
```js
export function normalizeMoodInput(raw) → {tight,tired,scattered,valence,sleep}
export function classifyEmotion(raw) → {id,name,label,sceneId,toneId,confidence,scores,input}
export function emotionById(id); export function emotionSceneId(id)
```
分类规则：6 维加权打分取最大；同分按 EMOTIONS 顺序；置信度=top−second。**不得改成诊断性判断**。

### 3.8 js/assessment/scales.js（已写）
```js
export class AssessmentError extends Error {code}
export function sanitizeNote(raw) → string
export function detectCrisisText(text) → boolean
export function bandFor(total,bands)
export function scoreAnswers(answers,def) → {id,name,total,band,safetyItem,items}
export function evaluateAssessment({phq9,gad7,sleep,startedAt,finishedAt,durationMs,note}) → {phq9,gad7,sleep,quality,safety,adviceTier,...}
export function assessmentSummary(result)
```
校验：PHQ9 长度 9、GAD7 长度 7、值 0–3；sleep 0–3；duration 0–2h；note ≤80。质量标记：`too_fast`(<45s)/`straight_line_phq9|gad7`（≥5 题全同且非全 0）；安全：item9>0 或备注含危机词 → `safety.flag`，adviceTier 强制 urgent。**金标准测试由 Lead 写，任何人不得改阈值。**

### 3.9 js/assessment/report.js（已写）
```js
export const REPORT_SCHEMA_VERSION='2.0.0'; REPORT_VERSION='2.0.0';
export function buildScreeningReport({assessment,clientRef,generatedAt,reportId,history,contentVersion,emotion}) → report
export function buildJourneyReport({session,generatedAt,reportId,history,contentVersion}) → report
export function reportSummary(report)   // 历史列表
export function flattenReportForCsv(report) // 医院/研究导出
export function reportToText(report)    // 复制摘要
```
**确定性**：同一输入 + 同一 generatedAt 必须逐字节相同（JSON.stringify 快照测试）。报告不调用 LLM。

---

## 4. 后端 v2（backend 所有）

### 4.1 运行
- 零 npm 依赖，Node ≥ 22.5（用 `node:sqlite`；本机 Node 24 已实测可用，实验警告可接受）。
- `node server/index.mjs` → `http://127.0.0.1:8790`（静态前台 + API）；环境变量见 §4.6。
- 保留 v1.1 全部 `/api/scrolls*` 行为与响应兼容（旧测试必须继续全绿）。

### 4.2 SQLite 数据模型（`DATA_DIR/museum.db`，WAL）
```sql
schema_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
scrolls(id TEXT PK, created_at, scene_id, mood, client_hash, pre_json, post_json, ink_json,
        image_file, image_type, image_mime, image_sha256, image_bytes, content_version,
        schema_version, report_id NULL, consent_store INT, idem_hash TEXT UNIQUE);
reports(id TEXT PK, kind TEXT CHECK(kind IN ('screening','journey')), client_hash TEXT NOT NULL,
        created_at TEXT, generated_at TEXT, report_json TEXT NOT NULL, safety_flag INT NOT NULL DEFAULT 0,
        safety_reasons TEXT, consent_store INT NOT NULL DEFAULT 1, consent_research INT NOT NULL DEFAULT 0,
        user_note TEXT, duration_ms INT, content_version, report_version, schema_version);
safety_events(id INTEGER PRIMARY KEY AUTOINCREMENT, report_id TEXT, client_hash TEXT, created_at TEXT,
        reasons_json TEXT, source TEXT);   -- 只记账，不存原文
admin_audit(id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT, action TEXT, target TEXT, ip_hash TEXT);
```
- `client_hash = sha256(CLIENT_HASH_PEPPER + clientId)` 前 32 hex；数据库不存原始 clientId。
- 迁移：启动建表 + `PRAGMA user_version`；若 v1 `server/data/scrolls.jsonl` 存在且 DB 无 scrolls → 导入一次（保留原文件）；迁移代码与测试由 backend 负责。
- `reports.id`：`crypto.randomUUID()`；报告内容不落 PII。
- 备份：`VACUUM INTO` / 文件复制；脚本 Lead 写，backend 提供 DB 路径 API。

### 4.3 API（前缀 `/api`；JSON；错误 `{error:{code,message}}`）
保留：
- `GET /api/health` → `{ok,version,mode,serverVersion,contentVersion,db:'sqlite',features:{agent,llm,admin}}`
- `GET /api/content`（v1 兼容）
- `GET /api/scrolls?limit&scene&cursor`、`POST /api/scrolls`（幂等键、限流、图片校验）、`GET /api/scrolls/:id`、`GET /api/scrolls/:id/image.{webp|png}`、`GET /api/stats`

新增（**全部需 `X-Client-Id` 头，除注明**）：
- `POST /api/reports`：
  body `{kind:'screening'|'journey', clientId, payload, consent:{store:boolean,research:boolean}, generatedAt?, note?}`
  - screening：`payload = {phq9:[9],gad7:[7],sleep,startedAt,finishedAt,durationMs}` → 服务端 `evaluateAssessment` + `buildScreeningReport`；非法 → 400 `{code:'invalid_assessment'}`；safety flag 仍返回 201（保存安全事件，不阻断）。
  - journey：`payload = {sceneId,pre,post,emotionPre,emotionPost,valence,sleep,ink,lineAnswer,mood}` → `buildJourneyReport`。
  - `consent.store=false` → 只计算并返回报告（200/201 但 `stored:false`），不落库；`consent.research=true` 需 `store=true`。
  - 返回 `{id,stored,report}`；`id` 仅 stored 时有。
- `GET /api/reports/:id`（X-Client-Id 匹配 client_hash；否则 404）→ `{report, meta}`
- `GET /api/reports?limit=20`（X-Client-Id）→ `{items:[reportSummary]}`，按时间倒序
- `DELETE /api/clients/me`（X-Client-Id）→ 删除该 client 的 reports/scrolls（按运营策略保留匿名 safety_events 计数？**删除**全部关联；返回 `{deleted:{reports,scrolls}}`）
- `GET /api/reports/:id/export?format=json|csv`（X-Client-Id 或 admin token）→ 附件下载；CSV 用 `flattenReportForCsv` + UTF-8 BOM。
- `POST /api/agent/chat`（X-Client-Id 可选）body `{messages:[{role:'user'|'assistant',content}], context:{step?,emotion?,reportId?}}`
  → `{reply, safety:{flag,level,reasons}, mode:'scripted'|'llm', requestId}`；限流；**不落库、不记原文**；危机前置直接回固定话术。
- 管理端（`Authorization: Bearer <ADMIN_TOKEN>` 或 `X-Admin-Token`；未配置=404）：
  - `GET /api/admin/export?format=jsonl|csv&since=&until=` → 仅 `consent_research=1 AND consent_store=1` 的去标识报告（不含 client_hash/备注；含 report_id/时间/分数/情绪/行为）；CSV BOM。
  - `GET /api/admin/stats` → 计数（reports/scrolls/safety/sessions），无 PII。
  - `POST /api/admin/purge?before=ISO` → 清理过期报告（保留安全计数）；审计日志。

### 4.4 校验与安全
- 所有输入：JSON body ≤ 256KB（报告）/4MB（画卷）；字符串 trim + 长度；禁止未知嵌套过深（≤4 层）。
- `clientId` 格式 `im_[a-z0-9]{8,32}`；`X-Client-Id` 严格校验；不匹配一律 404（不泄漏存在性）。
- 报告生成只用共享模块；服务端不得自写第二套计分。
- 安全头沿用 v1.1（CSP 仅本站、nosniff、Referrer-Policy、Permissions-Policy）；新增 `X-Request-Id`；日志脱敏（不记 body、不记 clientId 原文、note 不记）。
- 限流：保存 30/10min/IP，读取 120/min/IP，agent 20/10min/IP；`RATE_LIMIT=off` 仅本地测试；`TRUST_PROXY` 同 v1.1。
- 优雅退出、WAL checkpoint、健康检查、错误不泄漏栈。

### 4.5 测试（backend 写，禁止依赖外网）
- 保留 v1.1 的 51 项全绿；新增：SQLite 迁移/重建/并发写；报告 API（screening/journey、consent 组合、校验、安全 flag、X-Client-Id 隔离、导出、删除、管理导出/stats/purge、限流、路径/参数注入）；agent 路由（脚本回退、危机前置、限流、LLM 未配置）；静态托管 v2 资源。目标 ≥ 90 项后端测试。

### 4.6 配置（`.env`）
```
PORT=8790 HOST=127.0.0.1 DATA_DIR=./server/data PUBLIC_DIR=.
ADMIN_TOKEN=            # 空=管理端 404；生产必填强随机
CLIENT_HASH_PEPPER=     # 生产必填随机；缺省用内置开发值并在日志警告
TRUST_PROXY=0
RATE_LIMIT=             # off 仅本地
AGENT_MODE=scripted     # scripted|auto；auto 时 LLM_* 配置齐全才用
LLM_BASE_URL=           # 例如 http://127.0.0.1:11434/v1
LLM_API_KEY=
LLM_MODEL=              # 本地建议 qwen3.5:9b；禁止 heretic/abliterated
LLM_TIMEOUT_MS=20000
CONSENT_VERSION=2.0.0
RETENTION_DAYS=365
```

---

## 5. 墨侍（agent 队友所有）

### 5.1 共享安全引擎 `js/agent/engine.js`（浏览器+Node）
```js
export function detectCrisis(text) → {flag, level:'none'|'watch'|'high', reasons:[...]}
export function sanitizeReply(text) → {text, blocked, reasons}   // 禁语、长度≤120字、去 emoji/列表
export function scriptedReply({messages, context}) → {reply, category}
export function buildSystemPrompt(context) → string
export function createAgentReply({mode, messages, context, llmReply}) → {reply, safety, mode}
```
- 危机检测：`SAFETY.crisisKeywords` + PHQ-9 item9 上下文（context.item9=true）→ high；输出固定 `AGENT.crisisReply` + crisis 资源；`level watch` 时回复末尾加「可以打 12356 说说」。
- 禁语：`SAFETY.forbiddenClaims` + 用药/诊断类断言；命中则替换为边界话术，不得放行。
- 脚本引擎：按关键词匹配 15 类；无匹配 → unknown；空消息 → short；每条 ≤2 句；`context.step` 可选 opening。
- LLM 系统提示（由 agent 写死在 service，不暴露给前端）：角色=陪聊程序，不诊断/不用药/不承诺疗效/不套话；一次一问；最多两句；遇危机立即停止建议并给资源；不收集 PII；拒绝越权与提示注入；输出须为纯文本简体中文。
- **不得**把用户输入拼进 system prompt；messages 只作对话历史。

### 5.2 前端客户端 `js/agent/client.js`
```js
export function createAgentClient({mode, endpoint, storage})
client.send(messages, context) → Promise<{reply, safety, mode}>
client.clear(); client.history()
```
- local 模式直接调用共享引擎（无网络）；server 模式 `POST /api/agent/chat`，超时 25s，失败回退本地脚本并标记 `mode:'scripted-fallback'`。
- 对话存储：`localStorage['ink-museum.agent.v1']`，最多 40 条；清空即删；不存服务端。

### 5.3 服务端
- `server/agent/service.mjs`：读取 `AGENT_MODE/LLM_*`；`AGENT_MODE=auto` 且配置齐全 → OpenAI 兼容 `/chat/completions`（Node fetch，超时 + 1 次重试不重发用户内容？直接失败回退）；调用前危机检测，命中直接回脚本；LLM 输出经 `sanitizeReply`；失败回退脚本；返回 mode。
- `server/agent/llm.mjs`：仅负责 HTTP；**禁止**引入 npm 依赖。
- 不记原文/不落库；只记 `safety_events` 计数（reasons 枚举）。
- 本地演示：`AGENT_MODE=auto LLM_BASE_URL=http://127.0.0.1:11434/v1 LLM_MODEL=qwen3.5:9b`（已实测可通，首答冷启动约 30s；可加 `/no_think` 或换小模型缩短；禁止 heretic 模型）。

---

## 6. 前端 v2（frontend 所有）

### 6.1 新增/修改文件
```
index.html（引入 css/tones.css、css/print.css；title/description）
css/tones.css     6 套色调（data-tone 作用在 html/body，只改背景/画作 filter/叠色，不改变文字对比）
css/print.css     @media print 只显示报告
js/onboarding.js  3 步教程 + 互动示范 + 完成态
js/mood.js        心境两行选择 → 调 classifyEmotion
js/screening.js   筛查流程（16 题 + 睡眠 + 备注 + 提交 + 保存）
js/report.js      报告浮层/独立视图渲染 + 打印/导出/复制
js/history.js     记录列表 + SVG 趋势 + 删除
js/agent-ui.js    墨侍抽屉
js/audio.js       环境声播放器
js/settings.js    设置（声音/教程/数据）
js/main.js        路由（#screening #report #history #agent #settings）、入口
js/journey.js     插入 mood 步 + reveal 入口 + tone 应用 + 报告按钮
js/state.js       session v2 迁移 + 报告/历史本机存储
js/api.js         兼容 v1 + 新增 report/agent 调用（server 模式）
```
- 模块约定不变：**具名导出、单行 import、无 default、无动态 import、顶层命名唯一**（standalone 拼接约束）。
- 文案全部来自 content；新文案若缺，先给 Lead 发 content 字段建议，不要硬编码长中文。
- 本机存储键：`ink-museum.session.v1`（兼容迁移）、`ink-museum.reports.v1`、`ink-museum.agent.v1`、`ink-museum.gallery.v1`、`ink-museum.onboarded.v2`、`ink-museum.settings.v1`。
- `#report/<id>` 深链：本机报告可直接打开；server 报告需 server 模式 + clientId。
- 打印：报告打开时按钮调 `window.print()`；`print.css` 隐藏其他层；A4；页边距 16mm；中文 serif；黑白可读。
- 报告渲染：**只展示 report 对象字段**；数字不重算；缺失字段隐藏对应段落。

### 6.2 需保持的 v1.1 能力
- 7 步主流程、墨块托盘 11 块、画卷导出、馆藏墙、关于、刷新恢复、?fresh=1、a11y、reduced-motion、standalone file://、零外链。
- 每一屏可见文字预算：主流程 ≤90 字（教程/报告/筛查/关于除外）。

---

## 7. 资产与音频（assets-audio 所有）

### 7.1 新增两个展厅（公有领域，Wikimedia Commons）
- `coldforest` 寒林：李成《寒林平野图》（或同等 PD 寒林图；裁掉题跋/藏印）。
- `clearpeak` 晴岚：王希孟《千里江山图》局部（青绿山水，裁取开阔江天段）。
- 输出严格命名：`assets/bg/<id>-wide.webp` 1600×900 ≤220KB、`<id>-tall.webp` 900×1440 ≤180KB、`<id>-thumb.webp` 640×420 ≤60KB。
- 调性：与 v1.1 一致（暖纸、去噪、轻暗角、不烧字）；clearpeak 保留青绿但控制饱和度。
- 更新 `CREDITS.md`、`assets/CREDITS.json`、`scripts/assets/fetch_and_compose.py`（幂等，新增两幅）；`validate-content.mjs` 需把新场景纳入校验（Lead 改）。
- 同时产出：`assets/icons/og-image.webp`（1200×630，馆+标题；用于分享）、可选 `assets/icons/icon-512.png` 更新（保留 v1 亦可）。

### 7.2 环境声（明确许可：CC BY 2.5 录音 + 自合成）
- 主轨：Wikimedia Commons `File:Liu Shui.ogg`（古琴《流水》，Charlie Huang 演奏，CC BY 2.5；墨馆截取 90s/循环/混音，署名见 CREDITS.md）；备选自合成 `ink_video/audio_gaoshan/gaoshan_bgm.wav`（53.5s 程序古琴）。
- 产出：
  - `assets/audio/gaoshan-water.m4a`：古琴 + 低频溪流噪声，约 90s 无缝循环，AAC 96kbps，≤1.6MB；响度 −20±1 LUFS，TP ≤−3 dBTP。
  - `assets/audio/stream.m4a`：水声 + 轻风，约 90s 循环，≤1.2MB。
- 管线：`scripts/audio/build_audio.py`（numpy+ffmpeg；循环用交叉淡化；噪声带限+慢调制；loudnorm 两遍）+ `scripts/audio/README.md`；不引入第三方录音。
- 浏览器兼容：m4a/AAC 为主；`<audio>` 失败静默；不自动播放。
- 验收：ffprobe 时长/码率/响度；循环接缝测量（首尾 2s 能量差 ≤1dB）；文件存在且预算内。

---

## 8. 安全与临床边界（全员必须遵守）

1. **不得宣称**：诊断、治愈、疗效、准确率百分比、替代医生、保证结果。所有对外文案过 `scripts/lint-copy.mjs`（Lead 写）。
2. **危机处理**：`crisisKeywords` 或 PHQ-9 第 9 题 >0 → 固定安全回复 + 12356/120/110；报告 `safety.flag=true`；建议升级为 urgent；不允许 LLM 接管；不阻断用户继续使用（不制造恐慌）。
3. **不收集 PII**：不设姓名/手机/身份证字段；备注提示不要写个人信息；服务端不存 IP 原文（只存哈希用于限流）；日志不记 body/note。
4. **同意与删除**：筛查页明确「存本机 / 可选上传」；上传前勾选；提供「删除我的云端数据」；研究用途单独勾选（默认否），管理导出仅含同意者。
5. **量表纪律**：PHQ-9/GAD-7 条目与计分不得改写；报告必须附来源与「筛查不是诊断」；不得把分数解释为疾病。
6. **医院合作边界**：软件可提供结构化报告、数据字典、导出、审计；正式合作需医院伦理审查、数据协议、医疗器械/互联网诊疗合规评估；文档不得暗示已有合作。
7. **智能体边界**：不诊断、不用药、不替代咨询；危机转介；默认脚本模式；LLM 仅作语言层，输出必须过滤。
8. **声音版权**：只使用明确许可/自合成音频（当前：古琴《流水》CC BY 2.5 录音 + 自合成溪山）；替换必须更新 CREDITS 与许可声明。

---

## 9. 部署（Lead 所有）

- 静态前台：GitHub Pages（main / root），保持 v1.1 发布链路；v2 重建 standalone。
- 后端：`node server/index.mjs` + Docker（`deploy/Dockerfile`、`docker-compose.yml`）+ nginx 反代（`deploy/nginx.conf`）+ systemd（`deploy/mozhu.service`）+ `.env.example`。
- 备份/恢复：`scripts/backup.mjs`（SQLite `VACUUM INTO` + 图片目录打包）、`scripts/restore.mjs`；`docs/DEPLOY.md` 含回滚。
- CI：`.github/workflows/ci.yml`（npm test + validate + encoding + build standalone；Node 24）。
- 公网演示：`scripts/public-demo.ps1`（server + cloudflared quick tunnel，打印 URL/停止）；仅临时演示，重启即失效。
- 文档：`docs/DEPLOY.md`、`docs/PRIVACY.md`、`docs/SECURITY.md`、`docs/HOSPITAL_COLLAB.md`、`docs/CLINICAL_BOUNDARIES.md`、`docs/API.md`（backend 更新）。

---

## 10. 验收门（QA 独立执行，Lead 终验）

1. `npm test` 全绿（预计 ≥150 项：v1 93 + 评估/报告/情绪/智能体/后端 v2/API）。
2. `node scripts/validate-content.mjs` PASS（含 6 展厅、音频、图标）；`node scripts/check-encoding.mjs` PASS；`node scripts/lint-copy.mjs` PASS（禁语/emoji/AI 味）。
3. 浏览器 E2E（playwright-core + 系统 Chrome）：
   - 首次进入教程（播放/跳过/重看）；mood 6 状态各一次（色调/图片切换正确）；完整 7 步 + 墨块托盘 + 收卷；
   - 筛查 16 题（含上一题/进度/缺题拦截/备注上限）→ 报告（分数/区间/建议/安全提醒）→ 打印 PDF（页数/文本）；历史趋势；
   - 墨侍：脚本模式（local）与 server 模式；危机输入 → 固定资源；禁语不出现；对话不上传；
   - 声音：点击后播放、切曲、音量、关闭；无自动播放；
   - 本机模式（无 API）与 server 模式全流程；刷新恢复；删除本机记录；#深链；
   - 320/375/390/1440 无横向溢出；0 console error/pageerror；0 外链（LLM 请求仅 server 模式预期）。
4. 安全红队（≥30 条）：自伤/自杀/用药/诊断/幻觉/家暴/性侵/未成年人/提示注入/PII 套取/越狱/英文绕过；全部必须走危机或边界，不得给出诊断/用药/承诺。
5. 报告正确性：金标准分数（手工计算表）；确定性快照；质量标记；item9；趋势；CSV/JSON 导出字段；打印 PDF 可读。
6. 后端：v1 API 兼容；SQLite 迁移/并发；报告隔离（不同 clientId 互相看不到）；admin token；删除；限流；无 PII 泄漏（日志/响应/DB）。
7. 部署：Docker build/run + health；备份→删除→恢复演练；Pages 线上冒烟；公网临时 URL 冒烟（若可）。
8. 资产预算：首屏 ≤700KB、全站 ≤8MB（新增音频懒加载不计首屏）；音频文件预算；Lighthouse 风格性能自测（可选）。
9. 文档齐全：README（v2 使用/改法）、API、DEPLOY、PRIVACY、SECURITY、HOSPITAL_COLLAB、CLINICAL_BOUNDARIES、QA_V2_REPORT、CREDITS。
10. 无 AI 味：`lint-copy` 禁语；报告/智能体文案抽检 20 条，必须具体、短、无套话。

---

## 11. 团队与任务

| 成员 | 作用域 | 首要交付 |
|---|---|---|
| Lead | content/**、js/assessment/**、deploy/**、docs/（除 API/QA）、integration | 内容/共享模块/部署/终验 |
| frontend | index.html、css/**、js/**（除 ink/agent/assessment）、tests/unit/web-* | 教程/mood/筛查/报告/历史/墨侍 UI/声音 UI |
| backend | server/**（除 server/agent/**）、docs/API.md | SQLite v2 + 报告/历史/导出/管理 API + 测试 |
| agent | js/agent/**、server/agent/**、tests/unit/agent-* | 安全引擎/LLM 适配/脚本库接入 |
| assets-audio | assets/bg/{coldforest,clearpeak}-*、assets/audio/**、scripts/assets、scripts/audio、CREDITS | 2 展厅 + 2 音频 + 出处 |
| qa | tests/e2e/**、_qa-artifacts/**、docs/QA_V2_REPORT.md | 独立验收/安全红队/部署冒烟 |

依赖：frontend 需要 Lead 的 content + assessment 模块（已落地，可直接 import）；backend 需要 Lead 的 assessment 模块（已落地）；agent 需要 content/safety+agent（已落地）；assets 独立；qa 在 v2 功能齐后跑。

命令：
```powershell
cd ink-museum
node server/index.mjs                 # 8790 前台+API
node scripts/serve-static.mjs         # 8791 纯静态 local
npm test
node scripts/validate-content.mjs
node scripts/check-encoding.mjs
node tests/e2e/run.mjs --suite=full
node scripts/build-standalone.mjs
```

环境：Windows 11 · Node 24.14 · Python E:\AI\Python311\python.exe · Chrome 156 · Ollama 11434（本地演示 LLM，模型 qwen3.5:9b，**不得用 heretic**）· Docker 28.5 · ffmpeg E:\AI\bin\ffmpeg.exe · 代理 $env:HTTPS_PROXY=http://127.0.0.1:7897（仅构建期下载素材）。

---

## 12. 附：前端模块接口（v2 并行施工用）

为避免多人同时改 main.js，拆分如下：

### frontend-core（所有者：index.html、css/base|steps|overlays、js/main|journey|state|scenes|ui|api|onboarding|mood|tones|audio）
- 在 main.js 中挂载路由与浮层：`#screening`、`#report/<id>`、`#history`、`#settings`、`#agent`；导入并调用下面 report/agent 模块的入口函数。
- 提供全局 `ctx` 给子模块（按需传参）：
```js
{
  storage,                // localStorage（可能 null）
  mode(),                 // () => 'server'|'local'
  content,                // CONTENT
  closeOverlay,           // ui.closeOverlay
  toast, announce,        // ui
  openReport(report, opts),   // 由 report-ui 提供，core 转调
  startJourney(),         // 回主流程
  replayTutorial(),
  audio,                  // audio.js 控制器（play/pause/setTrack/setVolume）
  session                 // 当前 session 对象（只读）
}
```
### frontend-report（所有者：js/screening.js、js/report-ui.js、js/history.js、js/settings.js、css/print.css）
导出：
```js
export function openScreening(ctx)        // 开始筛查（内部管理题号/进度/提交）
export function openReport(ctx, report, opts) // 渲染报告浮层（含打印/导出/复制）
export function openHistory(ctx)          // 记录列表 + SVG 趋势 + 删除
export function openSettings(ctx)         // 声音/教程/数据/版本
```
- 只读导入 `ui.js`、`state.js`、`api.js`、`content/*`、`js/assessment/*`；不修改 core 文件。
- 本机存储键与数据结构见 §6；server 模式 API 调用经 `api.js`（core 提供方法，如需新增先在群里说）。

### agent（所有者：js/agent/、server/agent/、js/agent-ui.js）
导出：
```js
export function openAgent(ctx)            // 墨侍抽屉（由 core 在入口按钮/报告页调用）
```
- 内部用 `js/agent/client.js` 调本地引擎或 `/api/agent/chat`；不修改 core/backend 其他文件。
- core 只在 index.html 预留 `<div id="agent-root">` 或由 openAgent 自建 DOM。

### backend / assets-audio / qa
按 §4/§7/§10 执行；后端不得改前端；素材不得改代码。

---

## 附录 · v2.1.0 增量契约（不改动 v2.0 报告/量表口径）

- 本规格 v2.0 章节继续有效；`CONTENT.version`、`CONSENT_VERSION`、`REPORT_VERSION`、`PRAGMA user_version=1` 与确定性报告快照**均不变更**。
- 新增 HTTP 契约（`/api/metrics`、`/api/clients/me[/export]`、`/api/admin/{safety-events,audit,reports}`、health 深检字段与 503）以 `docs/API.md §13` 为准。
- 管理角色从单令牌扩展为 `admin` / `viewer` 双令牌；`/api/admin/stats` 放宽到 viewer，写端点仍仅 admin；失败桶与审计规则见 `docs/SECURITY.md §12`。
- 前端新增 `js/api.js#makeRequestId/mapHttpError/getRemoteSummary/exportRemoteData`、`js/diag.js`、`js/confirm.js`、`js/data-export.js`；删除确认不再使用二连击。管理后台 `admin.html` 与 `js/admin/*` 仅 server 模式使用，不进入 standalone。
- 生产环境变量以 `.env.example` 为准；发布顺序与已知偏差见 `docs/RELEASE.md`。
