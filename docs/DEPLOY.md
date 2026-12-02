# 墨馆 v2 · 部署手册（DEPLOY）

> 适用版本：ink-museum v2.0.0（静态前台 + 零依赖 Node 后端，SQLite 存储）
> 本文只讲「怎么把软件跑起来、备份、回滚、排查」；合规边界见文末 §10 与 `docs/PRIVACY.md`、`docs/SECURITY.md`。
> 一句话：**开发机 `node server/index.mjs` 即可跑完整功能；对外服务推荐 Docker 或 systemd + nginx(TLS)，数据放独立卷/目录并定期备份。**

---

## 1. 架构与拓扑

```
浏览器
  │  HTTPS
  ▼
nginx / Caddy（TLS、反代、gzip、安全头）     ← 可选但公网推荐
  │  http://127.0.0.1:8790
  ▼
node server/index.mjs（单进程，零 npm 依赖）
  ├─ 静态前台：PUBLIC_DIR（index.html/css/js/content/assets）
  ├─ API：/api/health /api/content /api/scrolls* /api/reports* /api/agent/chat /api/admin/*（v2）
  └─ 数据：DATA_DIR
       ├─ museum.db          SQLite（WAL 模式；scrolls/reports/safety_events/admin_audit/schema_meta）
       ├─ museum.db-wal/-shm 运行时文件（不要单独备份/拷贝）
       └─ images/<id>.<webp|png>  画卷图片
```

- 前台静态页面本身可完全无后端运行（GitHub Pages / `local` 模式）；后端只用于「馆藏上云、报告保存/历史、墨侍 server 模式、管理导出」。
- 单实例足够小馆规模；**不要**对同一 `DATA_DIR` 起多个后端进程（SQLite 写锁 + WAL）。
- 版本：`GET /api/health` 返回 `version/serverVersion/contentVersion`，可用于部署冒烟。

---

## 2. 本地运行（Windows / macOS / Linux 通用）

前置：Node ≥ 22.5（本机 v24；`node:sqlite` 需要），无需 `npm install`（零依赖）。

```powershell
cd ink-museum
node server/index.mjs
# 打开 http://127.0.0.1:8790        ← 前台 + API + 馆藏
#      http://127.0.0.1:8790/api/health ← 健康检查
```

- 环境变量：见根目录 `.env.example`（全部变量与默认值）。
- Node **不会自动读取 `.env`**：本地可用 `$env:PORT='8790'`（PowerShell）或 `node --env-file=.env server/index.mjs`。
- 默认数据目录 `./server/data`（已 gitignore）；想重置数据：停服后删除该目录即可（会重新建库）。
- 纯静态预览（无后端）：`node scripts/serve-static.mjs`（v1.1 脚本，默认 8791）。

冒烟命令（部署后/每次升级后建议跑）：

```bash
curl -fsS http://127.0.0.1:8790/api/health   # 期望 {"ok":true,...}
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8790/   # 期望 200
```

---

## 3. 单机部署（systemd，Linux 推荐）

以 Ubuntu 22.04/24.04 为例，部署目录 `/opt/ink-museum`，数据目录 `/var/lib/mozhu`。

```bash
# 1) 系统用户与目录
sudo useradd --system --home /opt/ink-museum --shell /usr/sbin/nologin mozhu
sudo mkdir -p /opt/ink-museum /etc/mozhu /var/lib/mozhu
sudo chown -R mozhu:mozhu /opt/ink-museum /var/lib/mozhu
sudo chmod 750 /var/lib/mozhu

# 2) 同步代码（git clone 或 rsync；不需 node_modules）
sudo rsync -a --delete ./ /opt/ink-museum/ --exclude .git --exclude node_modules --exclude _qa-artifacts --exclude dist

# 3) 环境变量（生产值！至少填 ADMIN_TOKEN / CLIENT_HASH_PEPPER）
sudo cp /opt/ink-museum/.env.example /etc/mozhu/mozhu.env
sudo chmod 600 /etc/mozhu/mozhu.env
sudo nano /etc/mozhu/mozhu.env

# 4) systemd
sudo cp /opt/ink-museum/deploy/mozhu.service /etc/systemd/system/mozhu.service
sudo systemctl daemon-reload
sudo systemctl enable --now mozhu
sudo systemctl status mozhu
curl -fsS http://127.0.0.1:8790/api/health

# 5) 反代 + TLS（见 §5）
```

- 服务单元已包含：`EnvironmentFile=/etc/mozhu/mozhu.env`、`DATA_DIR=/var/lib/mozhu`、`Restart=on-failure`、非特权用户、`ProtectSystem=strict` 等加固（见 `deploy/mozhu.service`）。
- 升级：同步代码 → `sudo systemctl restart mozhu` → 健康检查。数据库迁移由后端启动时自动执行（`PRAGMA user_version`）。
- 查看日志：`journalctl -u mozhu -f`。

---

## 4. Docker 部署（推荐给「一台机器交付」）

文件：`deploy/Dockerfile`、`deploy/docker-compose.yml`、`deploy/Dockerfile.dockerignore`。

```bash
cd ink-museum
cp .env.example .env      # 至少填 ADMIN_TOKEN / CLIENT_HASH_PEPPER；.env 不要提交
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs -f mozhu
curl -fsS http://127.0.0.1:8790/api/health
```

要点：

| 项 | 值/说明 |
|---|---|
| 镜像 | `node:24-slim`，非 root（uid 1000 `node`）；无 npm 依赖，构建快 |
| 构建上下文 | **仓库根目录**（compose 已配 `context: ..`）；`deploy/Dockerfile.dockerignore` 自动排除 `.git/node_modules/_qa-artifacts/dist/scripts/docs/tests`，上下文约数 MB |
| 数据卷 | 命名卷 `ink-museum-data` → 容器内 `/data`（= `DATA_DIR`）；`docker compose down` 不删卷 |
| 端口 | 默认只绑 `127.0.0.1:${MOZHU_PORT:-8790}`，由 nginx 对外；纯内网可改 `MOZHU_PORT=8790` 后自行放行 |
| 健康检查 | 容器 `HEALTHCHECK` 与 compose `healthcheck` 均轮询 `/api/health`（`docker inspect` 可看 health 状态） |
| 配置 | `env_file: ../.env`（可选，不存在也能启动；生产务必提供） |
| 日志 | json-file，10MB × 3 轮转 |
| 降权 | `security_opt: no-new-privileges`；USER node |

常用运维：

```bash
docker compose -f deploy/docker-compose.yml restart mozhu        # 重启
docker compose -f deploy/docker-compose.yml down                 # 停止（保留卷）
docker compose -f deploy/docker-compose.yml up -d --build        # 升级镜像
docker exec mozhu ls -la /data                                   # 确认 DB/图片
docker inspect --format '{{.State.Health.Status}}' mozhu         # healthy?
```

---

## 5. 反向代理与 TLS

文件：`deploy/nginx.conf`（单文件 conf.d 片段，含 80→443、TLS 占位、gzip、HSTS、缓存策略）。

1. 把 `deploy/nginx.conf` 中 `mozhu.example.com` 换成真实域名，复制到 `/etc/nginx/conf.d/mozhu.conf`。
2. 先起后端（§3 或 §4），再用 certbot 申请证书：

```bash
sudo apt install nginx certbot python3-certbot-nginx
sudo certbot --nginx -d mozhu.example.com     # 自动签发并改写 TLS 配置
sudo nginx -t && sudo systemctl reload nginx
```

3. 后端 `.env` 设 **`TRUST_PROXY=1`**（只有在反代后面才开；否则限流把所有用户当同一 IP）。
4. 防火墙：只开放 22/80/443；8790 只监听 127.0.0.1（systemd 默认；Docker compose 默认映射回环）。

关键约束（nginx.conf 已配，勿随意改）：

- `client_max_body_size 5m`：画卷上传后端限制 4MB，留余量；过小会 413。
- `/api/` 一律 `Cache-Control: no-store`；静态资源 1h 缓存；HTML 由后端 `no-cache`。
- CSP / `X-Content-Type-Options` / `Referrer-Policy` / `Permissions-Policy` **由后端下发**（见 `docs/SECURITY.md`），nginx 只补 HSTS/X-Frame-Options，避免双份 CSP 语义漂移。
- 点文件（`.env`、`.git`）已 deny。

Cloudflare / 其它 CDN：把后端放在其后面时同样设 `TRUST_PROXY=1`，并确认其回源只走 HTTPS/内网。

---

## 6. 备份、恢复与回滚

### 6.1 备份（零依赖）

```bash
# 默认：DATA_DIR=./server/data 或 $env:DATA_DIR；输出 ./backups/
node scripts/backup.mjs

# 指定目录（生产推荐）：
node scripts/backup.mjs --data-dir /var/lib/mozhu --out-dir /var/backups/mozhu

# 机器可读摘要（CI/cron 用）：
node scripts/backup.mjs --data-dir /var/lib/mozhu --out-dir /var/backups/mozhu --json
```

产物：`ink-museum-backup-<UTC时间戳>.tar`（**未压缩 tar**），包含：

- `museum.db`：用 SQLite `VACUUM INTO` 生成的一致性快照（**可在线备份**，不用停服）；
- `images/<id>.<webp|png>`：画卷图片；
- `legacy/scrolls.jsonl`：若存在 v1 JSONL（迁移兜底）；
- `manifest.json`：格式版本、DB/图片大小与 sha256、`PRAGMA integrity_check` 结果、各表行数。

定时（cron 示例，每天 03:30，保留 30 天）：

```cron
30 3 * * * cd /opt/ink-museum && /usr/bin/node scripts/backup.mjs --data-dir /var/lib/mozhu --out-dir /var/backups/mozhu >> /var/log/mozhu-backup.log 2>&1
45 3 * * * find /var/backups/mozhu -name 'ink-museum-backup-*.tar' -mtime +30 -delete
```

Docker 部署的备份（在宿主机执行，推荐）：

```bash
# 推荐做法：把命名卷换成宿主机绑定挂载，然后直接用宿主机脚本在线备份。
# 在 deploy/docker-compose.yml 的 volumes 里改成：
#   - ../data:/data
# 之后：
node scripts/backup.mjs --data-dir ./data --out-dir ./backups
```

如果坚持使用命名卷，两种可选方式（都不如绑定挂载方便）：

```bash
# 方式 A：停服后用 docker cp 拷出明文目录（一致性最稳，需短暂停机）
docker compose -f deploy/docker-compose.yml down
docker create --name mozhu-tmp -v ink-museum-data:/data ink-museum:2.0.0
docker cp mozhu-tmp:/data ./data-snapshot
docker rm mozhu-tmp
node scripts/backup.mjs --data-dir ./data-snapshot --out-dir ./backups
docker compose -f deploy/docker-compose.yml up -d

# 方式 B：以 root 找到卷挂载点，宿主机脚本直接在线备份（VACUUM INTO 可在线一致快照）
docker volume inspect ink-museum-data --format '{{.Mountpoint}}'
sudo node scripts/backup.mjs --data-dir <Mountpoint> --out-dir /var/backups/mozhu
```

> 备份产物是含心理相关数据的敏感文件：注意目录权限（建议 600/700）与离线/加密保存；详见 `docs/SECURITY.md`。

### 6.2 恢复（必须先停服）

```bash
# 1) 停服
sudo systemctl stop mozhu
# 或 docker compose -f deploy/docker-compose.yml down

# 2) 先 dry-run 校验备份（不改任何文件）
node scripts/restore.mjs /var/backups/mozhu/ink-museum-backup-20261201T033000Z.tar --data-dir /var/lib/mozhu --dry-run

# 3) 正式恢复（目标已有 DB 时必须 --force；旧库会自动改名 *.bak-<时间戳>）
node scripts/restore.mjs /var/backups/mozhu/ink-museum-backup-20261201T033000Z.tar --data-dir /var/lib/mozhu --force

# 4) 起服 + 冒烟
sudo systemctl start mozhu
curl -fsS http://127.0.0.1:8790/api/health
```

- 校验失败的备份（截断/篡改/sha256 不符）会**在写任何文件之前**拒绝。
- `--replace-images`：整目录替换图片（默认合并覆盖）。
- 恢复后脚本会再次执行 `PRAGMA integrity_check` 并打印表行数。
- 旧数据库备份 `museum.db.bak-*` / 旧图片目录 `images.bak-*` 确认无误后可手动删除。

### 6.3 回滚（升级出问题）

1. **代码回滚**：`git checkout <上一个 tag/commit>`（或切换回上一版镜像 tag）→ 重启服务；
2. **数据回滚**：停服 → `restore.mjs` 恢复升级前的备份 → 起服；
3. **数据库迁移**：v2 启动时按 `PRAGMA user_version` 自动迁移；**升级前务必先备份**（迁移不自动回退，回滚靠备份）；
4. Docker：`docker compose down` → 改回 image 标签/commit → `up -d --build`。

---

## 7. 监控与日常运维

| 项 | 做法 |
|---|---|
| 健康检查 | `GET /api/health` 200 且 `ok:true`；Docker HEALTHCHECK 与 systemd 已内置 |
| 存活监控 | UptimeRobot/自建脚本轮询 `https://域名/api/health`，连续 3 次失败告警 |
| 日志 | `journalctl -u mozhu -f` / `docker compose logs -f`；日志已脱敏（不含 body/clientId/note 原文） |
| 磁盘 | 监控 `DATA_DIR` 使用率（图片 + DB + WAL + 备份目录） |
| 备份 | 每日自动 + 定期抽查 `--dry-run` 可校验；至少异地/离线保留 1 份 |
| 证书 | certbot 自动续期（`systemctl status certbot.timer`） |
| 升级 | 先备份 → 替换代码/镜像 → 重启 → 健康检查 + 首页/馆藏冒烟 |

---

## 8. 常见故障排查

| 现象 | 可能原因 | 处理 |
|---|---|---|
| 启动报 `EADDRINUSE` | 端口被占（旧进程/别的服务） | `ss -lntp \| grep 8790`；`systemctl restart mozhu`；或换 `PORT` |
| 容器 `unhealthy` | 应用未起来/端口错/DB 权限 | `docker logs mozhu`；确认 `DATA_DIR` 可写、`PORT=8790` |
| 502 Bad Gateway | 后端没在 127.0.0.1:8790 / 反代上游地址错 | `curl 127.0.0.1:8790/api/health`；检查 `upstream` |
| 413 上传失败 | 画卷图片过大 | 前端图片应 ≤2.5MB；反代 `client_max_body_size` ≥5m |
| 429 请求太频繁 | 触发限流（保存/读/墨侍） | 正常保护；联调可临时 `RATE_LIMIT=off`（生产禁用） |
| 所有用户像同一 IP | 反代后没开 `TRUST_PROXY=1` | 在 `.env` 打开并重启 |
| `SQLITE_BUSY`/写锁 | 同一数据目录起了多个进程 | 只保留一个后端实例 |
| 恢复时提示有服务在跑 | 后端未停 | `systemctl stop mozhu` / `docker compose down` 后再 restore |
| 页面正常但馆藏/报告 404 | 后端未启动，前台处于 local 模式 | 起后端；检查 `/api/health` |
| 时区/日期不对 | 服务器 UTC vs 前台本地 | 服务器保持 UTC 即可；展示用浏览器本地时间 |

---

## 9. 公网演示（临时）

```powershell
# Windows 本机：起 server + cloudflared quick tunnel，打印 https://xxx.trycloudflare.com
powershell -ExecutionPolicy Bypass -File scripts/public-demo.ps1
# 只看本机（不开隧道）/ 自检：
powershell -ExecutionPolicy Bypass -File scripts/public-demo.ps1 -NoTunnel -SelfTest
```

- 仅**临时**演示：URL 随机、进程/隧道关闭即失效，数据写临时目录并清理。
- **不要**用临时地址收集真实用户数据；正式对外必须完成 §10 的合规条件。

---

## 10. 公网上线前置条件（合规与资质）

> 本仓库交付的是「可运行、可部署的软件」；**不是**合规认证。以下为公网提供服务前必须自行确认的边界。

1. **ICP 备案 + 公安备案（中国大陆服务器）**：域名需完成 ICP 备案（通过接入服务商），上线后按规定完成公安联网备案；境外服务器也要评估所在司法辖区要求。
2. **隐私告知与同意（PIPL）**：上线前必须有可访问的隐私政策（本文档配套 `docs/PRIVACY.md` 可作为底稿，需填入运营者信息与联系方式），首次使用完成告知，云端保存/研究用途需单独勾选同意。
3. **医疗合规边界**：本产品是「自评心境筛查 + 自我陪伴练习」，**不是医疗器械、不做诊断、不做互联网诊疗**；
   - 对外文案不得出现「诊断/治愈/疗效/准确率百分比/替代医生」等承诺（见 `content/safety.js` 与 `scripts/lint-copy.mjs`）；
   - 报告中必须有「筛查不是诊断」与危机资源（12356/120/110）；
   - 若要与医院合作、宣称临床用途，需另行完成伦理审查、数据协议、医疗器械/互联网诊疗相关合规评估（见 `docs/HOSPITAL_COLLAB.md`，若存在）；
   - 涉及未成年人的场景需额外评估（监护人同意、内容安全）。
4. **未成年人保护**：明确适龄范围与监护人同意路径；危机内容必须有转介资源。
5. **生成式 AI（若启用墨侍 LLM）**：`AGENT_MODE=scripted`（默认）不联网、无生成式服务合规义务；若改为 `auto` 并接第三方/云端 LLM，需评估《生成式人工智能服务管理暂行办法》相关要求（备案/安全评估/内容标识等）、第三方数据处理条款与跨境传输问题；默认推荐本机 Ollama（数据不出机）。
6. **数据安全**：按 `RETENTION_DAYS` 定期清理；管理端 `ADMIN_TOKEN` 强随机且妥善保管；备份文件等同敏感数据（含去标识但仍是心理相关数据），加密保存、限制访问。
7. **日志与审计**：保留必要的安全审计（`admin_audit`），日志不含 PII；发生安全事件按 `docs/SECURITY.md` 应急流程处理。
8. **内容安全**：墨侍输出必须过滤（禁诊断/用药/承诺），危机输入转介真人资源；见 `docs/SECURITY.md` 与 QA 安全红队报告。
9. **服务条款/免责声明**：与隐私政策一起在页脚/关于页可访问；保留变更通知机制。

---

## 11. 上线检查清单（COPY 使用）

- [ ] Node ≥22.5 / Docker 正常；`node server/index.mjs` 本地可跑
- [ ] `.env` 生产值：`ADMIN_TOKEN`、`CLIENT_HASH_PEPPER` 已填强随机；`TRUST_PROXY=1`（反代后）；日志确认限流开启
- [ ] `.env` 未被提交（`.gitignore` 含 `.env`；建议 Lead 补充）
- [ ] 反代 + TLS 生效；HTTP→HTTPS；HSTS；证书自动续期
- [ ] `GET /api/health` 200；首页/馆藏/筛查/报告/墨侍冒烟
- [ ] 备份任务已配置并跑通一次；`restore.mjs --dry-run` 校验通过
- [ ] 隐私政策/免责声明可访问；危机资源展示正常
- [ ] 日志无 PII（抽查）；管理端未配置 token 时返回 404
- [ ] 公网合规条件（§10）已确认

---

## 12. 文件索引

| 文件 | 用途 |
|---|---|
| `deploy/Dockerfile` | 生产镜像（node:24-slim、非 root、HEALTHCHECK、/data 卷） |
| `deploy/Dockerfile.dockerignore` | Dockerfile 专用上下文裁剪 |
| `deploy/docker-compose.yml` | 单实例 compose（卷/env_file/healthcheck/日志轮转） |
| `deploy/nginx.conf` | TLS 反代、HSTS、gzip、缓存、上传大小 |
| `deploy/mozhu.service` | systemd 单元（EnvironmentFile/StateDirectory/加固） |
| `.env.example` | 全量环境变量模板 |
| `scripts/backup.mjs` | 备份（VACUUM INTO + tar + manifest） |
| `scripts/restore.mjs` | 恢复（校验、停服提示、原子写入、完整性检查） |
| `scripts/public-demo.ps1` | 临时公网演示（cloudflared quick tunnel） |
| `.github/workflows/ci.yml` | CI 质量门（test/validate/encoding/standalone，不部署） |
| `docs/PRIVACY.md` | 隐私政策底稿（PIPL 口径） |
| `docs/SECURITY.md` | 安全说明与应急 |
## CI 工作流（GitHub Actions）

v2.1 起 CI 工作流已归位到 **`.github/workflows/ci.yml`**（旧的 `deploy/github-actions-ci.yml` 已删除）。若推送被 GitHub 的 `workflow` scope 拒绝，先执行 `gh auth refresh -h github.com -s workflow` 再推送，或在网页端新建同名文件粘贴内容。

工作流内容：Node 22/24 矩阵 → `npm test` → validate-content → check-encoding → lint-copy → check-size → build-standalone；独立 job 做 Docker build + health 冒烟与 systemd 单元语法检查（只做质量门，不部署）。

## v2.1 新增部署要点

1. **生产 pepper 必填**：`NODE_ENV=production` 且 `CLIENT_HASH_PEPPER` 为空/内置开发盐时，服务在打开数据库之前以退出码 1 拒绝启动；compose 头部注释与 `.env.example` 已同步。
2. **令牌**：`ADMIN_TOKEN`（写，≥32 字符）与 `ADMIN_VIEWER_TOKEN`（只读，≥32 字符且不得相同）。只配 viewer 时，导出/清理等写端点返回 404；`/api/admin/stats` 已放宽到 viewer。
3. **备份与演练**：`node scripts/backup.mjs --data-dir <dir> --out-dir <dir> --keep-days 30`；`node scripts/backup-drill.mjs --out-dir <dir>`。systemd timer 每日 02:30 执行备份。镜像内不含 `scripts/`，需要在线备份时把 compose 的命名卷改为**文档化绑定挂载**，在宿主机跑脚本。
4. **日志**：journald drop-in `deploy/journald-mozhu.conf`；文件日志轮转 `deploy/logrotate/mozhu.conf`。
5. **容器加固**：`init: true`、`read_only: true`、`tmpfs: /tmp`、`cap_drop: ALL`；镜像 pin `node:24.14-slim`，CI 会验证 tag 与 health。
6. **缓存与反代**：nginx 的静态 location 与 `/api/` location 均已删除 `add_header Cache-Control`，由后端统一下发 CSP/Cache-Control，HSTS 与 X-Frame-Options 因此覆盖这两个 location；js/mjs/css 为 `max-age=0, must-revalidate`，其余资源 1 小时，HTML 不缓存。
7. **灰度顺序**：后端先于 Pages（或同步）发布。v2.1 前端以 `/api/health.features.consentVersion` 门控 `consent.version`，避免打 v2.0 后端时被 400 拒绝。
8. **`DATA_DIR` 必须在 `PUBLIC_DIR` 外**：production 下若 `DATA_DIR` 位于静态根内（默认的 `./server/data` 就属于这种情况），启动会以 `data_dir_inside_public` 直接失败，避免 `museum.db` / `images/` 被静态服务下载。生产请用 `/var/lib/mozhu`（systemd）或 `/data`（容器）。
9. **管理失败桶是 IP 级**：`ADMIN_AUTH_LIMIT_MAX=10 / 15min` 按 IP 计数，同 IP 的其他管理员（含 viewer）会一起被 429。值班手册需写明：换网络/等待窗口，不要反复重试；成功鉴权不计入。
10. **日志二选一**：`mozhu.service` 使用 `StandardOutput=journal` 时，`deploy/logrotate/mozhu.conf` 对应用日志没有实际作用，只在自管文件日志（重定向到 `/var/log/mozhu/*.log`）时启用；journald 限额用 `deploy/journald-mozhu.conf`。
