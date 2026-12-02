# ink-museum v2.1.1 · 修复说明（在 WorkBuddy v2.1.0 交付包基础上）

日期：2026-12-02
基线：v2.1.0（WorkBuddy 交付，zip SHA256 `4c4dec01…8ff00`）

## 已修复（均为 v2.1.0 原包真实问题）

1. **管理后台白屏（P0）**：`js/admin/main.js` 从 `./api.js` 导入不存在的 `makeRequestId`，浏览器报
   `The requested module './api.js' does not provide an export named 'makeRequestId'`，`#admin-main` 永远为空。
   修复：`makeRequestId` 改为从 `../api.js` 导入（`js/admin/api.js` 本身也是从 `../api.js` 导入该函数）。
   复验：`node tests/e2e/v2-admin-ui.mjs` → **13/13 PASS**（登录框/角色 tab/安全/审计/导出/清理/0 console error）。
2. **管理页 favicon 404**：`admin.html` 增加 `<link rel="icon" href="assets/icons/icon-192.png">`，消除唯一的 console 404。
3. **数据权利 E2E 测试自身缺陷**：脚本用固定 CLIENT 通过 API 造数，但页面使用自己生成的 session clientId，
   导致设置页显示 0 份（测试误报，不是产品 bug）。已在页面加载前注入 session.clientId；该脚本在本机
   Playwright 环境下仍出现 `browser.close()` 后进程不退出（测试脚本问题），**该项未完成最终复验**，不宣称 PASS。

## 已独立复验（Node 24 / 本机 Chrome）

- `npm test` → **372/372 PASS**（0 fail/skip/todo）
- `npm run check` → validate-content / check-encoding / lint-copy / check-size 全 PASS
- `npm run build:standalone` → PASS（7,542KB / 34 模块 / 22 内联资源）
- `node tests/e2e/v2-admin-ui.mjs` → **13/13 PASS**
- `node tests/e2e/v2-about-contact.mjs` → **PASS**（关于页联系/隐私/0 外链）
- 安全：v2.1.0 已修复静态服务把 `museum.db`/`-wal` 匿名下载的 P0（白名单 + production 启动守卫）；本包保留

## 仍未闭环（与 v2.1.0 原报告一致）

- 浏览器 Web UI 全套 14 项：admin/about 已补跑；data-rights UI 受测试脚本影响未完成；其余以 QA 报告 pending 为准
- 运营方 A 级 7 项（域名/ICP/公安备案、隐私/协议主体、对外口径、危机值守 SOP、AGENT_MODE=scripted、服务器/TLS、生产密钥）
- 真实设备矩阵、渗透/等保、压测、公网 LLM 备案（若启用）

## CI 文件位置说明

本机 `.github/workflows/ci.yml` 已生成并通过测试引用，但当前 gh OAuth token 缺少 `workflow` scope，直接推送会被 GitHub 拒绝。因此仓库中同时保留一份源文件 `deploy/ci-workflow.yml`；启用方式：在 GitHub 网页新建 `.github/workflows/ci.yml` 粘贴内容，或 `gh auth refresh -h github.com -s workflow` 后复制推送。
