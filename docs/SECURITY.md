# 墨馆 v2 · 安全说明（SECURITY）

> 适用版本：ink-museum v2.0.0（静态前台 + 零依赖 Node 后端 + SQLite）
> 面向：部署/运维者、后续维护者、安全评审。
> 配套：`docs/DEPLOY.md`（部署）、`docs/PRIVACY.md`（隐私）、`docs/API.md`（接口，backend 维护）。
> 结论口径：本文件描述**已实现的防护与剩余风险**，不构成安全认证；公网正式服务需按 §9 自行完成等保/合规评估。

---

## 1. 资产与信任边界

| 资产 | 位置 | 敏感级别 |
|---|---|---|
| 匿名画卷 / 报告 / 量表作答 | `DATA_DIR/museum.db` + `DATA_DIR/images/` | 高（心理健康相关敏感信息） |
| 备份文件（同一数据快照） | 备份目录 | 高 |
| 管理端 token、哈希盐 | `.env` / `/etc/mozhu/mozhu.env` | 高（密钥） |
| LLM 凭据（可选） | `.env` | 高 |
| 静态前台代码/资产 | `PUBLIC_DIR` | 低 |
| 运行日志 | journald / docker logs | 中（需脱敏） |

信任边界：

```
不可信：公网访客、任意 HTTP 请求、上传的 JSON/图片、LLM 输入输出、备份文件内容
可信：本机进程、DATA_DIR 文件系统（但需按最小权限）、部署者配置的 env、反向代理（仅当 TRUST_PROXY=1）
```

---

## 2. 威胁模型与对应控制

| # | 威胁 | 可能后果 | 已实现控制 | 剩余风险/建议 |
|---|---|---|---|---|
| T1 | 公网暴破管理端 | 窃取/导出报告 | `ADMIN_TOKEN` 为空 ⇒ 管理端 404；仅 Bearer/X-Admin-Token；建议 32B 随机；审计日志 | 无 MFA/无登录限速细化 ⇒ 反代层加 IP 限速/告警；token 泄漏即全量风险 |
| T2 | 越权读取他人报告 | 隐私泄漏 | 所有报告接口按 `X-Client-Id` 的 `client_hash` 隔离，不匹配一律 404（不泄漏存在性） | clientId 若泄漏可被冒用（匿名 ID 无认证）；前端勿把 clientId 暴露给第三方 |
| T3 | 注入（SQL / header / 路径） | 数据破坏/越权 | 参数化 SQL（backend 负责）；`clientId`/id 白名单正则；静态路径 `decodeURIComponent`+`path.resolve` 前缀校验 + realpath 越界校验 | 新增 SQL 必须用参数绑定；禁止字符串拼 SQL |
| T4 | 上传攻击（超大/伪装/畸形） | DoS、存储滥用、内容伪造 | JSON body 上限（画卷 4MB/报告 256KB）；图片 data URL 仅 webp/png、解码 ≤2.5MB、magic 校验；未知字段忽略；不存自由文本 | 不做图片二次转码/反序列化，无病毒扫描 |
| T5 | 路径穿越 / 隐藏文件泄漏 | 读任意文件 | 静态服务仅 `PUBLIC_DIR` 内、拒绝 `..%2f`/`..%5c`/NUL、符号链接越界校验；nginx 额外 deny 点文件 | 生产务必 `PUBLIC_DIR` 只放前台产物，勿指向仓库根 |
| T6 | 刷接口 / DoS | 资源耗尽 | 限流：保存/读/agent 分桶（默认值见 SPEC §4.4）；超限 429 + Retry-After；`TRUST_PROXY` 正确配置后按真实 IP | 单进程内存限流，重启清零、多实例不共享；大流量需反代/WAF 层限速 |
| T7 | 日志泄漏 PII | 隐私事件 | 日志不记 body / 原始 clientId / note；`client_hash` 盐化；错误不返回堆栈 | 运维不要打开调试级 body 日志；日志收集系统权限收敛 |
| T8 | LLM 提示注入 / 越狱 / 有害输出 | 输出诊断/用药/承诺、诱导内容 | 默认 `scripted` 不联网；危机前置固定话术 + 真人资源；`sanitizeReply` 过滤禁语/长度；系统提示不拼接用户输入；失败回退脚本 | LLM 仍是概率系统，需持续红队；不得用去审查模型；建议仅本机模型 |
| T9 | 危机内容处理失败 | 用户风险、法律风险 | 危机关键词 + PHQ-9 item9 → `safety.flag`、urgent 建议、固定资源（12356/120/110）；不阻断使用 | 关键词表需随场景维护；人工兜底渠道与值班机制由运营方建立 |
| T10 | 备份泄漏/损坏 | 敏感数据外泄 / 无法恢复 | 备份含 manifest sha256 + `integrity_check`；恢复前全量校验；旧库恢复前改名保留 | 备份是敏感数据：加密（OS 磁盘加密/age/gpg）、权限 600/700、异地离线；轮换删除 |
| T11 | 依赖供应链 | 恶意包 | **零 npm 依赖**（只用 Node 内置模块）；CI 无 install 步骤 | Node 镜像/运行时需跟进安全更新；升级前看 CHANGELOG |
| T12 | 容器/主机权限 | 逃逸、横向 | 非 root（uid 1000）；`no-new-privileges`；systemd `ProtectSystem=strict`、`NoNewPrivileges` 等加固；只开 22/80/443 | 宿主补丁、防火墙、SSH 加固需自行维护 |
| T13 | 数据残留 | 删除不彻底 | 云端删除接口删除关联行；本机清除；`RETENTION_DAYS` 清理；备份轮换 | 备份中的历史快照需按备份策略淘汰；文件系统/SSD 物理残留由宿主磁盘加密缓解 |
| T14 | 中间人 / 明文传输 | 内容窃听 | nginx TLS 1.2/1.3 + HSTS；后端默认只监听 127.0.0.1 | 纯 IP/HTTP 仅限本机；证书续期需监控 |

---

## 3. 已实现的安全响应头（应用层，后端统一下发）

```http
Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()
```

- CSP 仅允许本站资源（图片允许 `data:`）；**前台不能使用内联 `<script>`**（内联样式允许）。
- 反代层额外补：`Strict-Transport-Security`、`X-Frame-Options`（见 `deploy/nginx.conf`）；**不重复下发 CSP**，避免双份策略冲突。
- API 错误统一 `{error:{code,message}}`，不返回堆栈；未预期异常只记录服务端日志。

---

## 4. 密钥与配置管理

| 密钥 | 作用 | 要求 |
|---|---|---|
| `ADMIN_TOKEN` | 管理端 Bearer token（导出/统计/清理） | 生产**必填**，≥32 字节随机 hex；仅存在于服务端 env；丢失旋转即可（无状态） |
| `CLIENT_HASH_PEPPER` | `client_hash = sha256(pepper + clientId)` 的盐 | 生产**必填**随机；一旦更换，所有 `client_hash` 变化 ⇒ 用户无法再关联云端历史数据（需迁移/公告策略），**上线后慎换** |
| `LLM_API_KEY` | 第三方/自建 LLM 凭据（可选） | 仅 `AGENT_MODE=auto` 需要；不要写进前端/仓库；默认脚本模式不需要 |
| `.env` | 上述配置 | 权限 600；`.gitignore` 忽略；Docker 可用 env_file；生产建议用 secret manager |

生成随机值：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# 或
openssl rand -hex 32
```

配置检查：

```bash
# 确认管理端未配置时不可用（应 404）
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8790/api/admin/stats
# 确认已配置时可鉴权（200/401 行为按 API.md）
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" http://127.0.0.1:8790/api/admin/stats
```

---

## 5. 部署加固清单

- [ ] 只暴露 80/443（TLS），后端 8790 仅监听 127.0.0.1 或容器内网
- [ ] 反代后 `TRUST_PROXY=1`，并确认 `X-Forwarded-For` 只由反代写入（否则可伪造绕过限流）
- [ ] `RATE_LIMIT` 保持开启（生产禁止 `off`）
- [ ] `.env` 600、不进仓库、不在命令行明文暴露（`ps` 可见）
- [ ] 服务以非 root 运行（systemd 用户 / Docker `node` 用户）
- [ ] 备份目录权限收紧并加密；至少 1 份离线
- [ ] 日志轮转与保留策略；`journald` `SystemMaxUse` 上限
- [ ] 系统与 Node/镜像定期更新（关注 Node 安全版本；本机 v24）
- [ ] 管理端只在必要时启用；定期轮换 token
- [ ] 若对外提供，准备隐私政策/免责声明与危机转介渠道

---

## 6. 日志与审计

- 业务日志**不得**记录：请求体、备注、原始 clientId、IP 原文、LLM 对话原文。
- 建议记录：启动/退出、迁移、管理端操作（`admin_audit`：时间/动作/目标/ip_hash）、安全事件计数（原因枚举）。
- 前端/后端日志中若需排查，使用 `client_hash` / 报告 id / 请求 id（`X-Request-Id`）关联，不打印内容。
- 审计查询：`sqlite3 museum.db 'select * from admin_audit order by id desc limit 50;'`（在停服或只读副本上执行）。
- 告警建议：管理端 401 激增、429 激增、5xx 比例、备份失败、磁盘 >80%、健康检查连续失败。

---

## 7. 应急响应（Runbook）

### 7.1 发现管理端 token 泄漏

```bash
# 1) 立即轮换（无状态，旧 token 立即失效）
#    修改 .env 的 ADMIN_TOKEN → 重启服务
sudo systemctl restart mozhu        # 或 docker compose ... restart
# 2) 审查审计日志：是否有异常导出/清理
# 3) 评估是否需通知受影响用户/监管（按 PIPL 数据泄露通知要求）
```

### 7.2 怀疑数据泄漏 / 服务器被入侵

1. **隔离**：停止对外入口（反代下线/防火墙阻断），保留现场；
2. **取证**：保存日志、`admin_audit`、备份校验记录；不要立即清空；
3. **止损**：轮换 `ADMIN_TOKEN`、`CLIENT_HASH_PEPPER`（注意 §4 的关联影响）、LLM key；升级补丁；
4. **恢复**：从可信备份恢复（`scripts/restore.mjs --dry-run` 先校验），全量改密；
5. **通知**：按法律法规评估是否 72 小时内通知用户与监管部门；准备内外部通报；
6. **复盘**：记录时间线/根因/改进项，更新本文件与 CI/测试。

### 7.3 误删 / 数据损坏

```bash
sudo systemctl stop mozhu
node scripts/restore.mjs <最近可用备份.tar> --data-dir /var/lib/mozhu --dry-run   # 校验
node scripts/restore.mjs <最近可用备份.tar> --data-dir /var/lib/mozhu --force
sudo systemctl start mozhu
curl -fsS http://127.0.0.1:8790/api/health
```

### 7.4 危机内容 / 自伤相关事件

- 产品内：命中危机词/PHQ-9 item9>0 → 固定资源（12356 / 120 / 110）+ urgent 建议；不阻断使用、不制造恐慌；
- 运营侧：如需人工介入，须有明确值班与转介流程（本软件不提供 24h 人工危机干预）；
- 不得在报告中给出诊断/用药/疗效承诺；对外口径见 `docs/PRIVACY.md` §10。

---

## 8. 安全测试（已纳入/建议纳入）

| 测试 | 位置/命令 |
|---|---|
| 后端 API 安全（路径/参数/限流/隔离/管理 token/上传 magic） | `npm test`（server 测试，backend 维护） |
| 安全红队 ≥30 条（自伤/用药/家暴/性侵/未成年人/提示注入/PII/英文绕过） | QA E2E（SPEC §10 #4）与 agent 单测 |
| 编码/乱码检查 | `node scripts/check-encoding.mjs` |
| 文案禁语检查 | `node scripts/lint-copy.mjs`（Lead 提供后） |
| 部署冒烟 | `docs/DEPLOY.md` §11 清单；Docker health / 备份恢复演练 |

---

## 9. 合规提示（非安全认证）

公网提供服务前，除本文件的技术措施外，还需按 `docs/DEPLOY.md` §10 完成：ICP/公安备案、隐私政策与同意、医疗边界声明、未成年人保护、生成式 AI（如启用 LLM）相关合规、数据留存与删除机制、等保（按业务规模与主管部门要求）等评估。本仓库交付的是**可运行软件与安全基线**，不替代合规审查。

---

## 10. 已知限制

1. 管理端只有单一静态 token，无 MFA、无细粒度权限、无登录失败锁定（可在反代层加）。
2. 限流为单进程内存实现：重启清零、多实例不共享；当前架构按单实例设计。
3. 使用 Node 内置 `node:sqlite`（实验特性）：需跟进 Node 24 的安全更新；升级前先在测试环境跑 `npm test` 与备份恢复演练。
4. 无 WAF/IDS/自动入侵检测；公网建议在反代/CDN 层补充。
5. 图片不做转码/病毒扫描（只做类型与大小校验）。
6. 前端为静态页面，CSP 已限制外链；若后续引入内联脚本需同步调整 CSP。
7. `CLIENT_HASH_PEPPER` 轮换会导致云端数据与用户匿名 ID 失联（见 §4），需迁移方案。

---

## 11. 漏洞上报

发现安全问题请勿公开披露，联系：【待填：安全联系人/邮箱】。请在报告中包含：影响版本、复现步骤、影响面、建议修复。响应时限：收到后 3 个工作日内确认、15 个工作日内给出处理计划（视严重程度调整）。

---

## 12. v2.1.0 安全变更

### 12.1 结构化日志

`LOG_FORMAT=json|text`，生产默认 json。公共字段：`ts, level, event, msg, rid`；其他字段按字母序。text 模式首段与 v2.0 逐字兼容（`GET /api/admin/stats 200 3ms rid=...`）。

| event | level | 专属字段 |
|---|---|---|
| `http.access` | info（health/metrics 为 debug） | `method, path`（无 query）, `status, ms, bucket?` |
| `http.error` | 4xx warn / 5xx error | `status, code, stack?`（仅 5xx） |
| `ratelimit.blocked` | warn | `bucket, retryAfterSec` |
| `admin.auth_failed` | warn | `ipHashPrefix`（8 hex） |
| `admin.action` | info | `action, target` |
| `safety.event` | info | `source, reasons[], reportId` |
| `config.warn` / `config.error` | warn / error | `code, env, message` |
| `server.start` / `server.stop` | info | `url, mode, version, nodeEnv` / `signal, ms` |

**绝不写入**：body、clientId 原文、note、对话、令牌、IP 原文、query string。CLI 横幅（含 `listening on`）在日志释放之前一次性写出，保持纯文本首行。

### 12.2 鉴权与配置

- 双令牌：`ADMIN_TOKEN`（写）与 `ADMIN_VIEWER_TOKEN`（只读，≥32 字符且不得相同）；失败 10 次 / 15 分钟 / IP 后 429 + `Retry-After`，成功不计数。
- 生产 fail-fast：dev pepper、`RATE_LIMIT=off`、令牌过短或两令牌相同 → 启动失败且不创建 DB 文件；警告项以 `config.warn` 输出。
- 管理只读接口不写审计，避免运营者日常查询污染 `admin_audit`；`admin_auth_failed` 是唯一新增审计动作。
- 容器与 systemd 加固：`read_only` 根文件系统、`cap_drop: ALL`、非 root、`ProtectSystem=strict`、`NoNewPrivileges`、日志轮转与 journald 限额。
- 前端全局错误兜底只写环形诊断缓冲（`ink-museum.diag.v1`，最近 20 条，字段白名单）并 toast，**不** `preventDefault`、**不** `console.error`，保留浏览器控制台的回归探错能力。诊断信息不属于用户内容，清空本机记录后仍可复制给客服。

### 12.3 静态资源暴露面

- 静态托管采用**白名单**：仅放行 `/index.html`、`/admin.html`、`/manifest.webmanifest`、`/robots.txt`、`/.nojekyll`、`/README.md`，以及 `/css/`、`/js/`、`/content/`、`/assets/`、`/data/` 五类前缀；目录首页 `.../index.html` 可公开，但首段命中 `server|docs|tests|scripts|deploy|node_modules|_qa-artifacts|backups|.git|.github` 时一律拒绝。
- 白名单之外一律 404（不泄漏存在性）；`server/data/museum.db`、`museum.db-wal`、`server/config.mjs`、`docs/*`、`tests/*`、`scripts/*`、`deploy/*`、`package.json`、`.env`、`.git/*`、`_qa-artifacts/*` 均不可匿名下载。纯静态预览脚本 `scripts/serve-static.mjs` 复用同一判定。
- `DATA_DIR` 必须位于 `PUBLIC_DIR` 之外。production 下若 `DATA_DIR` 落在 `PUBLIC_DIR` 内，启动直接失败（`data_dir_inside_public`），避免数据库与图片被静态服务暴露；非 production 仅告警。默认 `DATA_DIR=./server/data` 在项目根内，**只适用于本地开发**。