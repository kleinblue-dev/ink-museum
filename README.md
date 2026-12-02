# 墨馆 ink-museum v2.1.1

**一座可以走进的水墨小馆。** 选一幅宋元名作，落一笔墨；可做一次标准化心理筛查，收一卷自己的画，拿走一份能打印的报告。

- 线上（静态前台，本机模式完整可用）：<https://kleinblue-dev.github.io/ink-museum/>
- 源码：<https://github.com/kleinblue-dev/ink-museum>
- 前身：[墨间 · 一段与自己的相处](https://kleinblue-dev.github.io/mojian/) × [墨心 · 水墨小游戏](https://kleinblue-dev.github.io/ink-mind/)
- 方法：REA 拆解博物馆水墨展陈（[docs/REA_MUSEUM.md](docs/REA_MUSEUM.md)），v2 规格见 [docs/V2_SPEC.md](docs/V2_SPEC.md)

> **筛查不是诊断。** 本产品提供自我观察与标准化筛查（PHQ-9 / GAD-7），不是医疗器械，不替代医生；报告仅供自我了解与就医沟通参考。详见 [docs/CLINICAL_BOUNDARIES.md](docs/CLINICAL_BOUNDARIES.md) 与 [docs/HOSPITAL_COLLAB.md](docs/HOSPITAL_COLLAB.md)。

> **上线状态**：当前是可演示 / 内测 / 私有部署版本，不是可直接公开运营的医疗健康软件；公开上线前需完成运营方 A 级事项（域名/备案/主体/危机值守/密钥等），详见 [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md) 与 [docs/RELEASE.md](docs/RELEASE.md) §7。

## v2.1.1 变更摘要（在 v2.1.0 基础上）

- 修复管理后台白屏：`js/admin/main.js` 的 `makeRequestId` 改从 `../api.js` 导入；`admin.html` 补 favicon，管理后台 13/13 E2E 通过。
- 其余 v2.1.0 变更见下。

## v2.1.0 变更摘要

- **可运维**：结构化日志（text/json）、生产配置 fail-fast、health 浅检/深检/503、`/api/metrics`、管理端只读令牌与失败桶/审计。
- **数据权利**：设置页/记录页可查看云端计数、导出本机或云端全部数据；删除云端数据改为确认浮层（失败可重试、带请求编号）。
- **联系与出处**：关于页新增「联系与反馈」；出处统一标注古琴《流水》CC BY 2.5；报告确定性快照与量表逻辑不变。
- **缓存与部署**：静态资源 ETag/304 与 Cache-Control 分级；nginx 两处 location 头统一由后端下发；备份保留期、恢复演练、日志轮转与容器加固。
- **测试与门禁**：`npm test` 357+ 项全绿（以实际输出为准）；`npm run check` 含内容/编码/文案/行数四门禁；CI 覆盖 Node 22/24 与 Docker/systemd。详见 [docs/RELEASE.md](docs/RELEASE.md)。

---

## 一眼看懂

| 老师要求 | v2 对应 |
|---|---|
| 新手教程 | 首次进入 3 步教程（可跳过、可重看；第 2 步可直接拖一笔） |
| 情绪对应不同图片与色调 | 5 题心境检查 → 6 种状态（沉郁/紧绷/疲惫/纷乱/明快/静水），每种绑定一幅画 + 一套色调；推荐墨境可换 |
| 用后出心理报告（不用 MBTI） | PHQ-9 + GAD-7 + 睡眠影响 + 行为记录 → 可打印报告、历史趋势、JSON/CSV 导出；附「筛查不是诊断」与危机资源 |
| 完整软件、可上线部署 | 静态前台 + 零依赖 Node/SQLite 后端（报告/历史/导出/管理）+ Docker/nginx/systemd/备份/CI + 隐私与安全文档 |
| 心理智能体 + 高山流水白噪音 | 「墨侍」安全陪聊（脚本模式默认，可接本地/兼容 OpenAI 的 LLM；危机直接转介 12356/120）；古琴《流水》真实录音（CC BY 2.5）+ 自合成溪山 |

**手机端**：同一网址自适应，扫码打开：

![手机扫码](docs/screenshots/mobile-qr.png)

## 玩法

1. **入馆**：一画一门的入口；第一次来会先看教程。
2. **墨馆**（约 5–8 分钟）：看一眼此刻（紧/累/乱）→ 选心境（沉/平/明 + 昨夜睡得）→ 得到「合此刻」的墨境 → 听一句 → 落墨（自由笔或 11 块芥子园墨块）→ 再看一眼 → 收卷（画卷 + 朱砂印 + 展签），可存馆藏或带走；可「看这一程」生成墨迹报告。
3. **心迹**（约 3 分钟）：PHQ-9 9 题 + GAD-7 7 题 + 睡眠影响 + 可选备注 → 报告（分数/区间/建议/安全提醒）→ 打印 / 存 PDF / 导出 JSON / 看历史趋势。
4. **墨侍**：随时可开；对话默认只留本机；遇危机关键词直接给 12356 / 120 / 110 与安全步骤。
5. **声音**：可选「高山流水」（古琴《流水》+ 极轻溪流，真实录音 CC BY 2.5）或「溪山」（自合成水与风）；也可在「设置 → 本机音乐」选自己设备上的音频（只存本机、不上传）——想听《兰亭集序》等有版权的曲子，请用自己合法持有的文件。默认关，点开才播。

![入馆](docs/screenshots/01-enter.webp)
![落墨 · 墨块托盘](docs/screenshots/03-ink-tray.webp)
![收卷](docs/screenshots/04-reveal.webp)

## 3 分钟开始

```powershell
cd ink-museum
node server/index.mjs            # http://127.0.0.1:8790  前台 + API + 报告/历史（SQLite）
node scripts/serve-static.mjs    # http://127.0.0.1:8791  纯静态，本机模式（无云端）
node scripts/build-standalone.mjs  # dist/standalone.html  单文件离线版
```

可选的环境声与 LLM（默认都关/不用）：

```powershell
copy .env.example .env
# 本地演示墨侍：Ollama 11434 + qwen3.5:9b（对齐模型；禁止 heretic/abliterated）
# AGENT_MODE=auto
# LLM_BASE_URL=http://127.0.0.1:11434/v1
# LLM_MODEL=qwen3.5:9b
```

## 改东西（90% 的改动只碰 content/）

| 想改什么 | 改哪里 |
|---|---|
| 文案 / 展厅 / 墨色 / 按钮 | `content/content.js` |
| 情绪分型 / 6 套色调 / 推荐墨境 | `content/emotions.js` + `css/tones.css`（分类算法在 `js/assessment/emotion.js`） |
| 量表条目 / 阈值 / 来源 | `content/instruments.js`（**不得擅自改**，见 `docs/CLINICAL_BOUNDARIES.md`） |
| 报告措辞 / 筛查 UI | `content/report.js` |
| 墨侍人格 / 边界 / 脚本回复 | `content/agent.js` + `js/agent/engine.js` |
| 教程文案 | `content/onboarding.js` |
| 声音曲目 | `content/audio.js` + `assets/audio/` |
| 报告/筛查/历史 UI | `js/screening.js`、`js/report-ui.js`、`js/history.js`、`css/print.css` |
| 后端存储/接口 | `server/`（SQLite v2；契约 `docs/API.md`） |
| 部署 | `deploy/` + `docs/DEPLOY.md` |

## 前后端怎么分工

```
content/（唯一内容源）──┬── 前台 import（浏览器，local-first）
                        └── 后端 import（Node，报告服务端生成）
js/assessment/（纯函数）──┬── 前台：筛查→报告（本机）
                          └── 后端：校验/生成/保存（同一套算法）
```
- 前台：原生 ES module + CSS，无构建、运行时零外链；无 API 时自动本机模式（localStorage）。
- 后端：零 npm 依赖，Node ≥22.5（`node:sqlite`）；同端口托管前台 + `/api/*`；默认 scripted 墨侍，不接外网。
- 数据默认只在本机；主动保存才上传匿名编号 + 报告；可删除。

## 测试与验收

```powershell
npm test                                 # 单测 + 后端测试（含评估金标准）
node scripts/validate-content.mjs        # 内容/量表/资产/预算门禁
node scripts/check-encoding.mjs          # 编码门禁
node scripts/lint-copy.mjs               # 文案门禁（AI 味/医疗承诺/MBTI/emoji）
node tests/e2e/run.mjs --suite=full      # 浏览器 E2E（playwright-core + 系统 Chrome）
node scripts/build-standalone.mjs        # 单文件离线版
```

验收报告：[docs/QA_V2_REPORT.md](docs/QA_V2_REPORT.md)（独立 QA 复跑，含安全红队与证据路径）。

## 部署

- 静态前台：GitHub Pages（`scripts/deploy-pages.ps1`）。
- 全栈：`deploy/Dockerfile` / `docker compose` / `nginx.conf` / `systemd`；步骤见 [docs/DEPLOY.md](docs/DEPLOY.md)。
- 备份恢复：`node scripts/backup.mjs`、`node scripts/restore.mjs`。
- 临时公网演示：`scripts/public-demo.ps1`（cloudflared quick tunnel，仅演示；重启失效）。

## 边界（诚实版）

- **不是诊断**：量表是标准化筛查，报告不是诊断；与医院合作需要伦理审查、效度研究与合规评估，软件已准备数据/报告/导出/审计，但合作本身尚未发生。
- **未做临床效度研究**：不宣称本产品的准确率；文献性能只属于原始量表研究（见 `docs/HOSPITAL_COLLAB.md`）。
- **墨侍不是医生**：默认脚本模式；LLM 仅语言层，输出过滤、危机转介；不使用 abliterated/heretic 模型。
- **公网**：正式上线需服务器/域名/备案/隐私与医疗合规评估；当前提供可运行代码与部署套件，Pages 为静态前台（本机模式）。
- **行为数据**：落墨笔数/停留等只描述操作，不作心理推断。

## 出处

- 背景：黄公望《富春山居图》、郭熙《早春图》、马远《水图》、文同《墨竹图》、倪瓒《容膝斋图》、李成《寒林平野图》、王希孟《千里江山图》——公有领域，逐张见 [CREDITS.md](CREDITS.md)。
- 墨块：《芥子园画传》白描页（清代刻本，公有领域），数据沿用墨心项目。
- 量表：PHQ-9（Kroenke 2001）、GAD-7（Spitzer 2006），可免费使用与翻译；本产品不改条目。
- 声音：「高山流水」为古琴《流水》真实录音（演奏 Charlie Huang，Wikimedia Commons，CC BY 2.5；墨馆剪辑/循环/混音并叠加极轻溪流），「溪山」为程序化合成水与风；「本机音乐」由用户自己选择设备上的文件，只存 IndexedDB、不上传，墨馆不内置任何版权曲；详见 CREDITS.md。
- 整理、程序与整体设计：**kleinblue-dev**。
