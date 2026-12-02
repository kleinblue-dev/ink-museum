# 墨馆 ink-museum v2.1.0 · 发布手册

| 项 | 值 |
|---|---|
| 版本 | v2.1.1（基线 v2.1.0；v2.1.0 基于 v2.0.0 commit `657aead`） |
| 发布日期 | 2026-12-02 |
| 补丁 | v2.1.1 修管理后台白屏 + admin favicon（见 docs/PATCH_NOTES_V2.1.1.md） |
| 适用 | 单机 Node 服务（server 模式）+ GitHub Pages 静态前台（local 模式） |
| 零依赖 | 无 `dependencies` / `devDependencies`，无构建步骤（除可选的 standalone 单文件产物） |

## 1. 版本号落点

| 位置 | 值 |
|---|---|
| `package.json#version` | `2.1.0` |
| `server/config.mjs#SERVER_VERSION` | `2.1.0` |
| `content/content.js#about.version` | `v2.1.0` |
| `deploy/Dockerfile` label + `deploy/docker-compose.yml#image` | `2.1.0` |
| `scripts/backup.mjs` manifest.app.version | 来自 `SERVER_VERSION` |

**不 bump**：`CONTENT.version`（2.0.0）、`CONSENT_VERSION`（2.0.0）、`REPORT_VERSION` / `REPORT_SCHEMA_VERSION`、SQLite `schema_version` meta 与 `PRAGMA user_version=1`。报告确定性快照的契约保持不变。

## 2. 发布顺序（灰度）

1. **后端先上**：Node 22.5+ / 24；生产必须提供 `CLIENT_HASH_PEPPER`（≥32 字符随机值），`ADMIN_TOKEN`、`ADMIN_VIEWER_TOKEN` 建议 ≥32 字符且互不相同。缺 pepper 会以退出码 1 拒绝启动且不创建数据库文件。
2. **健康检查**：`curl -fsS http://127.0.0.1:8790/api/health` 应为 `ok:true`；带 viewer 令牌的 `?deep=1` 应返回 `deep:true` 与 `dbStats`。
3. **静态/Pages 后上**：v2.1 前端只在 `/api/health.features.consentVersion` 存在时才带 `consent.version`；若 Pages 先于后端发布，云端保存不会因未知字段被 v2.0 后端拒绝。
4. **CI**：`.github/workflows/ci.yml` 覆盖 Node 22/24 的 `npm test`、四门禁、`check:size`、standalone 构建，以及 Docker build + health 冒烟与 systemd 单元语法检查。

## 3. 部署形态

- **systemd**：`deploy/mozhu.service`；日志进 journald（限流配置 `deploy/journald-mozhu.conf`：200M / 30 天）；文件日志用 `deploy/logrotate/mozhu.conf`（daily / rotate 14 / compress）。
- **Docker**：`deploy/Dockerfile` 固定 `node:24.14-slim`（PRD 示例 pin；CI 的 docker job 会实际拉取验证，若官方移除该 tag 需更新为本期最新 24.x 并记录）；`init: true`、`read_only: true`、`tmpfs: /tmp`、`cap_drop: ALL`，非 root 运行。
- **备份**：`node scripts/backup.mjs --data-dir ... --out-dir ... --keep-days 30`；systemd 单元 `mozhu-backup.service` + `mozhu-backup.timer`（每日 02:30，Persistent=true）。备份脚本在宿主机运行；compose 使用命名卷时建议改为文档化的绑定挂载（见 `docs/DEPLOY.md`）。
- **恢复演练**：`node scripts/backup-drill.mjs --out-dir <备份目录>`。成功打印 `DRILL PASS`；篡改/损坏备份会打印 `DRILL FAIL` 并退出 1，不触碰生产数据目录。

## 4. 新环境变量

`NODE_ENV`、`LOG_FORMAT`、`LOG_LEVEL`、`ADMIN_VIEWER_TOKEN`、`ADMIN_AUTH_LIMIT_MAX`、`ADMIN_AUTH_LIMIT_WINDOW_MS`、`CSP_REPORT_URI`。完整清单与默认值见 `.env.example`。

## 5. 验收命令

```bash
npm test                          # 单元 + 集成测试（v2.1.0 基线 372 项）
npm run check                     # validate-content + check-encoding + lint-copy + check-size
npm run build:standalone          # 单文件离线产物（不含管理后台模块）
node tests/e2e/copy-audit.mjs --strict
node tests/e2e/v2-data-rights.mjs
node tests/e2e/v2-about-contact.mjs
node tests/e2e/v2-admin-ui.mjs
node tests/e2e/v2-deploy-check.mjs
```

## 6. 已知约束与偏差

- 深检 `dbStats` 键名不叫 `db`（与既有 `db:'sqlite'` 冲突），`SELECT 1` 的探测上界由 `busy_timeout=5000` 决定（node:sqlite 同步 API 无语句级超时）。
- 静态 `js/mjs/css` 改 `max-age=0, must-revalidate`，其余静态资源保持 `max-age=3600`（媒体 1 天与旧断言冲突，按主理人拍板保留）；nginx 静态与 `/api/` location 均不再下发 Cache-Control，统一由后端给出，从而让 server 级 HSTS/X-Frame-Options 覆盖这两个 location。
- `generatedAt` 只加未来 5 分钟上界，不加历史下界（设备时钟错误会导致合法保存失败）。
- `js/report-ui.js`、`js/state.js`、`js/main.js` 的 check-size 阈值高于通用 600 行，原因是 v2.0 快照即已超过；阈值取当前基线 + 余量以阻止继续膨胀。
- 管理只读端点不写审计（内测期 1–2 名运营者，审计噪音大于价值）。
- 诊断信息保存在 `ink-museum.diag.v1`；「清空本机记录」不会删除它，在隐私文案中已说明，便于用户复制给客服。

## 7. 运营方待办（上线检查清单）

阻塞级别：**A = 不完成不得对外开放**；B = 开放前应完成；C = 上线后 30 天内。以下 21 项来自 `docs/PRD_V2.1.md §7`，工程侧已完成的部分见备注。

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

## 8. 回滚步骤

1. **停服**：`systemctl stop mozhu`（或 `docker compose -f deploy/docker-compose.yml down`）；确认进程已退出，避免恢复时写库冲突。
2. **恢复数据库**：用升级前备份恢复 `museum.db`（`node scripts/restore.mjs <备份.tar> --data-dir <DATA_DIR> --force`，或手工解包覆盖）；**同时删除残留的 `museum.db-wal` 与 `museum.db-shm`**，否则旧库可能被未 checkpoint 的 WAL 污染。
3. **恢复图片**：恢复备份中的 `images/`（`restore.mjs` 默认合并覆盖；需要整目录替换时加 `--replace-images`），确认 `images/` 与数据库画卷 ID 对齐。
4. **回滚代码/镜像**：`git checkout <上一个 tag/commit>` 后重启；Docker 则把 `deploy/docker-compose.yml` 的 `image:` 改回上一版 tag（如 `ink-museum:2.0.0`）并 `up -d --build`；静态站同步回滚到上一版 Pages 产物。
5. **校验**：`curl -fsS http://127.0.0.1:8790/api/health` 应 `ok:true`；`/api/stats` 的 `total` 与备份 manifest 的 `scrolls` 一致；带 admin 令牌 `GET /api/admin/stats` 核对 reports/scrolls 计数；抽查一条画卷图片可访问。
6. **观察窗口**：至少观察 30 分钟（错误日志、5xx、429、磁盘、health 连续成功），确认无迁移残留报错后再恢复对外流量。
