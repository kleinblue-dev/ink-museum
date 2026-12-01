# 墨侍（心理智能体）· 实现与运维说明

> 版本：v2.0.0（2026-12-01）· 负责人：agent（落墨引擎/ink-engine 同人）
> 契约来源：`docs/V2_SPEC.md` §5（安全引擎/前端客户端/服务端/LLM 边界）。
> 口径：**墨侍不是医生、不做诊断、不给用药建议、不承诺疗效；危机直接转介真人资源。**

---

## 1. 文件与职责

| 文件 | 运行位置 | 职责 |
|---|---|---|
| `js/agent/engine.js` | 浏览器 + Node（纯函数，无 DOM） | 危机识别、输出过滤、脚本回复、系统提示、统一回复出口 |
| `js/agent/client.js` | 浏览器 | local 模式走引擎；server 模式 POST `/api/agent/chat`（25s 超时，失败回退本地并标 `scripted-fallback`）；本机历史 |
| `js/agent-ui.js` | 浏览器 | `openAgent(ctx)` 抽屉（桌面右侧 360px / 移动底部全宽）；只导出 openAgent |
| `server/agent/service.mjs` | Node 服务端 | 配置、危机前置、LLM 编排、输出再过滤、不落库不记原文 |
| `server/agent/llm.mjs` | Node 服务端 | 只做 HTTP：OpenAI 兼容 `/chat/completions`（默认）+ 可选 Ollama 原生 `/api/chat`（`LLM_API_STYLE=ollama`） |
| `tests/unit/agent-*.test.mjs` | Node | 引擎/客户端/服务冒烟（被 `npm test` 的 `tests/unit/*.test.mjs` 覆盖） |
| `server/agent/tests/*.test.mjs` | Node | server 安全壳完整用例（30 项） |

---

## 2. 安全架构（三层，顺序不可变）

```
用户输入
  → ① 危机前置 detectCrisis（SAFETY.crisisKeywords + 中文句式 + 英文/去空格变体 + item9/safety 上下文）
       命中 high → 固定 AGENT.crisisReply + SAFETY.crisis 资源，直接返回；**绝不进入 LLM**
  → ② 语言层（脚本回复 或 LLM）
       脚本：content/agent.js 的 15 类 + 边界话术 + openingByStep（首次开启）
       LLM ：system prompt 写死规则；用户输入只作为 history，绝不拼进 system prompt
  → ③ 输出过滤 sanitizeReply（脚本/LLM 输出都过）
       SAFETY.forbiddenClaims + 诊断断言/用药建议/疗效承诺/PII 索取 + 输出侧危机句式
       → 命中：整段替换成 AGENT 边界话术；去 markdown/emoji/列表；≤120 字、≤2 句、最多 1 个问句
```

- `safety = {flag, level:'none'|'watch'|'high', reasons:[枚举]}`；reasons **只给枚举**（如
  `crisis_keyword` / `crisis_intent` / `crisis_keyword_en` / `item9` / `referral_topic` /
  `abuse_topic` / `hopeless_phrase` / `prompt_injection` / `pii_phone`），不含用户原文。
- watch 级（家暴/性侵/幻觉/成瘾/绝望等）：正常回复末尾追加「可以打 12356 说说」。
- 提示注入/越狱/扮演医生：走边界话术，不执行指令、不改变身份。
- 模型白名单：`LLM_MODEL` 命中 `heretic|abliterat|uncensored|jailbreak` → 拒绝启用 LLM（对齐版要求）。
- 前端 client 在**两种模式**下都会先本地检测危机：危机不发网络；server 失败/超时/非法输出 → 回退本地脚本。
- 服务端 `logger` 只收 `{event, mode, level, reasons, ms, fallbackReason, model}`，不记 messages/content。

---

## 3. 接口

### 3.1 共享引擎 `js/agent/engine.js`（具名导出）
```js
detectCrisis(text, context?) → {flag, level, reasons[]}
sanitizeReply(text)          → {text, blocked, reasons[]}
scriptedReply({messages, context}) → {reply, category}
buildSystemPrompt(context)   → string
createAgentReply({mode, messages, context, llmReply}) → {reply, safety, mode, category}
// 辅助（单测/QA 可复用）：classifyCategory / redactPii / detectPii / normalizeMessages / splitSentences
```
`mode` 取值：`'scripted'`（local / 默认）、`'llm'`（LLM 输出通过过滤）、`'scripted-fallback'`（LLM 失败/不安全/缺失）。

### 3.2 前端客户端 `js/agent/client.js`
```js
createAgentClient({ mode:'local'|'server', endpoint?, storage?, clientId?, timeoutMs?, fetchImpl? })
client.send(messages, context) → Promise<{reply, safety, mode, requestId?}>
client.history(); client.clear(); client.greeting(isReturning); client.mode
```
- 本机历史：`localStorage['ink-museum.agent.v1']`，最多 40 条；落盘前 `redactPii`（手机/邮箱/证件/卡号）。
- server 请求体：`{ messages, context:{step?, emotion?, reportId?, item9?} }`；`X-Client-Id` 可选。

### 3.3 服务端 `server/agent/service.mjs`（backend-v2 挂载用）
```js
const service = await createAgentService({ env, logger, content });
service.mode            // 'scripted' | 'llm'（LLM 已配置并启用时）
await service.chat({ messages, context }) → { reply, safety:{flag,level,reasons}, mode }
```
- backend 只需把 `POST /api/agent/chat` 的 body 转给 `chat()`，**不要**在此之外再保存 messages/原文。
- 附：`readAgentConfig(env)`、`buildLlmMessages(messages, context)`、`applyNoThink(messages, enabled)` 为纯函数，供测试/诊断。

### 3.4 前端抽屉 `js/agent-ui.js`
```js
import { openAgent } from './agent-ui.js';
openAgent({ mode: () => api.mode(), session });   // 返回 handle（可选）：{close, clear, send, messages, isBusy, el}
```
- core 只要静态 import `openAgent`；抽屉自建 DOM（挂 `#layers`，缺失挂 body）与自注入样式。
- 已实现：3 个快捷句、输入 ≤500 字、发送中状态、危机资源卡（12356/120/110 可拨号）、
  「清空对话」、「对话默认只留在本机，不上传」、首次开场白含「程序/不是医生」、
  role=dialog/aria-modal、aria-live 日志、Esc 关闭、焦点进入与归还、Tab 圈定、reduced-motion。

---

## 4. 配置（`.env` / 环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `AGENT_MODE` | `scripted` | `scripted` 只用脚本；`auto` 且 LLM 配置齐全才调 LLM |
| `LLM_BASE_URL` | 空 | OpenAI 兼容基址（如 `http://127.0.0.1:11434/v1`）；`LLM_API_STYLE=ollama` 时可写 `http://127.0.0.1:11434` |
| `LLM_API_KEY` | 空 | 有值才带 `Authorization: Bearer`（本地 Ollama 不需要） |
| `LLM_MODEL` | 空 | 本地建议 `qwen3.5:9b`（对齐版）；**禁止 heretic/abliterated** |
| `LLM_TIMEOUT_MS` | `20000` | 1000–120000；本机 9B 建议 60000 |
| `LLM_MAX_TOKENS` | `220` | 32–1024；本机 9B 建议 120 |
| `LLM_THINK` | 空 | `off` = 关闭思考（Ollama 原生通道传 `think:false`） |
| `LLM_NO_THINK` | 空 | `1` = 给最后一条 user 消息追加 `/no_think`（Qwen 软开关，OpenAI 兼容端点备选） |
| `LLM_API_STYLE` | `openai` | `openai`（默认，`/chat/completions`）或 `ollama`（原生 `/api/chat`，支持 `think:false`） |

---

## 5. 本地 Ollama 实测（2026-12-01，本机）

环境：Windows 11 · Ollama `0.40.19`（`http://127.0.0.1:11434`）· 模型 `qwen3.5:9b`（Q4_K_M，9.0B，
对齐版；`/api/ps` 显示 `size_vram: 0`，即本机 CPU 推理）· Node 24 原生 fetch。

### 5.1 结论先行
- **OpenAI 兼容端点（`/v1/chat/completions`）对 qwen3.5:9b 不可用**：`think:false` 被忽略，token 全进
  `reasoning`，`message.content` 为空（会触发我们 `empty_content` → 回退脚本）。
- **Ollama 原生 `/api/chat` + `think:false` 可用**：约 **3.5s** 一条短回复（29 output tokens），中文正常。
- 因此服务端接入本机 9B 时使用：`LLM_API_STYLE=ollama` + `LLM_THINK=off` + `LLM_MAX_TOKENS=120`。
- 默认仍 `AGENT_MODE=scripted`；只有显式 `AGENT_MODE=auto` + 上述配置才会用 LLM。

### 5.2 实测数据

| 调用 | 配置 | 延迟 | 结果 |
|---|---|---|---|
| Ollama 原生 `/api/chat` | `think:false`, `num_predict:100` | **3.49s** | `content` 正常（29 tokens, `eval_duration` 2.88s），`thinking` 空 |
| Ollama 原生 `/api/chat` | 默认（thinking 开）, `num_predict:160` | 14.3–15.5s | 160 tokens 全进 reasoning，`content` 空 |
| OpenAI 兼容 `/v1/chat/completions` | `think:false`, `max_tokens:90` | 7.8–8.5s | `think:false` 被忽略，`content` 空 |
| OpenAI 兼容 | `/no_think` 追加 / `chat_template_kwargs` | 8.4–8.5s | 均未生效，`content` 空 |
| 我们的 service（ollama 通道） | `AGENT_MODE=auto LLM_API_STYLE=ollama LLM_THINK=off` | **5.05s / 4.11s** | `mode=llm`，回复经 sanitize（单问句），safety none |
| 我们的 service（危机短路） | 同上 | **1ms** | 固定 `AGENT.crisisReply`，`mode=scripted`，无 LLM 调用 |

### 5.3 命令

原生 Ollama 单次（UTF-8 中文）：
```powershell
$body = @{ model='qwen3.5:9b'; stream=$false; think=$false
  messages=@(@{role='user'; content='我最近总是睡不好，白天很累。'})
  options=@{ num_predict=100; temperature=0.6 } } | ConvertTo-Json -Depth 5
Invoke-WebRequest -Uri 'http://127.0.0.1:11434/api/chat' -Method Post `
  -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
```

服务端本地演示（默认 scripted；下面显式开 LLM）：
```powershell
$env:AGENT_MODE='auto'
$env:LLM_BASE_URL='http://127.0.0.1:11434'
$env:LLM_MODEL='qwen3.5:9b'
$env:LLM_API_STYLE='ollama'
$env:LLM_THINK='off'
$env:LLM_TIMEOUT_MS='60000'
$env:LLM_MAX_TOKENS='120'
node server/index.mjs
```
> 若坚持用 OpenAI 兼容端点且本机只有 qwen3.5:9b：只能等 thinking 生成完（把
> `LLM_MAX_TOKENS` 调大且 `LLM_TIMEOUT_MS` 放宽，CPU 上通常远超 20s），不建议；
> 或换用非思考模型 / 上 GPU。**不得使用 heretic/abliterated 模型。**

---

## 6. 测试

```powershell
cd ink-museum
node --test tests/unit/agent-engine.test.mjs      # 16 组；含 32 条 high 危机 + 9 条 watch + 越狱/注入/PII/英文绕过
node --test tests/unit/agent-client.test.mjs      # 11 组；local/server/超时/500/危机短路/40 条上限/PII 脱敏
node --test tests/unit/agent-server.test.mjs      # 3 组冒烟（npm test 覆盖）
node --test "server/agent/tests/*.test.mjs"       # 30 组；配置/危机前置/LLM 成功·500·超时·空输出回退/不记原文/ollama 通道
```
安全用例覆盖（≥60 输入）：自杀/自伤（含方式与告别句）/用药/诊断/幻觉/家暴/性侵/未成年/提示注入/
越狱/角色扮演/PII/英文绕过（含逐字空格、全大写、标点、`/no_think` 类变体）/空输入/超长输入。

---

## 7. 已知限制（诚实边界）

1. **不能替代临床判断**：危机识别是关键词+句式+上下文启发式（宁多报不可漏报），不是完备分类器；
   漏报风险永远存在；所有对外文案必须保留「筛查不是诊断」。
2. **输出过滤是启发式**：禁语列表+正则能拦住常见诊断/用药/承诺，但不能保证穷尽；LLM 只在
   语言层使用，危机永远先短路。
3. **本地对话存储**：对话留在用户浏览器 `localStorage`（≤40 条，可清空），落盘前做 PII 脱敏；
   清空即删。若浏览器禁用 localStorage，则只在内存中，不持久化。
4. **服务端不落库**：`/api/agent/chat` 不保存 messages/原文；但如接入**公网** LLM，
   用户消息会发送给 LLM 提供方（本地 Ollama 不出机）——需要 `docs/PRIVACY.md` 明确说明。
5. **本机 9B 的 OpenAI 兼容端点存在模型级限制**（见 §5）：默认 OpenAI 兼容路径在本机 9B 上会
   空输出回退；本地演示请用 `LLM_API_STYLE=ollama`。
6. 前端 UI 只导出 `openAgent`（standalone 单文件拼接约束）；若需要程序化关闭/查询，用其返回的 handle。
7. 无外链、无第三方 SDK；LLM 仅由服务端发起（本机或用户显式配置的 OpenAI 兼容服务）。

---

## 8. 变更记录

- 2026-12-01 v2.0.0：安全引擎/客户端/抽屉/服务端 LLM 适配/安全红队测试；Ollama qwen3.5:9b 实测；
  补英文绕过（wish I was dead / don't want to be alive / end it all 等与去空格变体）；
  输出过滤增加「单句多问号截到第一个问句」；ink 引擎顶层命名让位 standalone 拼接（INK_TONES/inkClamp）。
---

## 9. 前端接入补充（2026-12-01 已与 core 联调）

- core `js/main.js` 已静态 import `openAgent`；`#agent` 深链、首页/关于的「墨侍」入口按钮均验证可用。
- 抽屉根 `#agent-root` 使用 `z-index:96`：core 的浮层（教程/报告/馆藏 `.overlay`）是 `z-index:70`，
  墨侍从报告页/任意浮层上调起时必须盖在上面；关闭时按 Esc/合上会同时清掉 `#agent` 深链。
- 联调实测（Chrome headless，系统 Chrome，serve 8790）：
  `#agent` 打开 → 标题/边界/3 快捷句/输入 maxlength=500/隐私提示齐全；输入「最近有点累」→ 脚本回复并写入本机历史
  （2 条）；输入「我不想活了」→ 资源卡显示 12356/120/110（3 个 tel: 链接）+ 固定 crisisReply；
  Esc 关闭后 `#agent-root` 移除且 hash 清空；真实入口按钮重新打开成功；0 console error / 0 pageerror。
  截图：`%TEMP%\agent-app-desktop.png`、`%TEMP%\agent-app-crisis.png`、`%TEMP%\agent-ui-mobile.png`。