#!/usr/bin/env node
// 墨馆后端入口（v2.0）：node server/index.mjs
// 同端口：API（/api/*）+ 前台静态文件（PUBLIC_DIR，默认项目根）
// 存储：DATA_DIR/museum.db（SQLite + WAL）；v1 的 scrolls.jsonl 会在启动时一次性迁移（保留原文件）
// 环境变量：PORT / HOST / DATA_DIR / PUBLIC_DIR / TRUST_PROXY / DATA_DIR
//          ADMIN_TOKEN / CLIENT_HASH_PEPPER / AGENT_MODE / LLM_* / CONSENT_VERSION / RETENTION_DAYS
//          SAVE_LIMIT_* / REPORT_LIMIT_* / AGENT_LIMIT_* / READ_LIMIT_* / RATE_LIMIT=off
// 命令行：--no-static 只跑 API；--env-file=.env 由 Node 原生支持（node --env-file=.env server/index.mjs）
import { startServer } from './app.mjs';
import { SERVER_VERSION, DEFAULTS } from './config.mjs';

/**
 * 横幅之前产生的所有日志先进缓冲，横幅写出后一次性回放，保证「listening on」始终是首行纯文本。
 * @param {Console} target
 */
function createDeferredSink(target = console) {
  const queue = [];
  let released = false;
  const push = (level, args) => {
    // 结构化信息行（含 config.warn）统一走 stdout；只有 error 走 stderr。
    const targetLevel = level === 'warn' ? 'info' : level;
    if (released) target[targetLevel](...args);
    else queue.push([targetLevel, args]);
  };
  const sink = {
    log: (...args) => push('log', args),
    info: (...args) => push('info', args),
    warn: (...args) => push('warn', args),
    error: (...args) => push('error', args)
  };
  sink.release = () => {
    released = true;
    for (const [level, args] of queue) target[level](...args);
    queue.length = 0;
  };
  return sink;
}

async function main() {
  const sink = createDeferredSink(console);
  const app = await startServer({ env: process.env, argv: process.argv.slice(2), logger: sink });
  const { config } = app;
  const url = app.url;
  const mode = config.noStatic ? 'api' : 'static+api';

  // 第一行是机器可读就绪信号（QA/部署脚本可匹配 listening on <url> mode=<mode>）
  // 全部信息行一次性写入 stdout：保证等待 "listening on" 的脚本能同时读到后面几行（避免读到半截日志的竞态）
  const lines = [];
  lines.push(`[ink-museum] listening on ${url} mode=${mode}`);
  lines.push(`  墨馆后端 v${SERVER_VERSION}（零依赖 Node，SQLite + API + 静态同端口）`);
  lines.push(`  API      ${url}/api/health`);
  lines.push(`  模式     ${mode}${config.noStatic ? '（--no-static：只跑 API）' : '（同端口托管前台静态文件）'}`);
  lines.push(`  静态目录 ${config.noStatic ? '已禁用' : config.publicDir}`);
  lines.push(`  数据目录 ${config.dataDir}`);
  lines.push(`  数据库   ${app.store.dbPath}（WAL）`);
  lines.push(`  墨侍     mode=${config.agentMode}${config.llmConfigured ? `（LLM：${config.llmModel} @ ${config.llmBaseUrl}）` : '（脚本模式，未启用 LLM）'}`);
  lines.push(`  管理端   ${config.adminToken ? '已启用（ADMIN_TOKEN）' : '未启用（ADMIN_TOKEN 为空 → 管理端 404）'}`);
  lines.push(`  配置     ${config.nodeEnv} · 警告 ${app.configWarnings.length} 条${app.configWarnings.length ? '（见下方日志）' : ''}`);
  lines.push(`  限流     ${config.rateLimitEnabled
    ? `画卷 ${config.saveLimit.max} 次/${Math.round(config.saveLimit.windowMs / 1000)}s、报告 ${config.reportLimit.max} 次/${Math.round(config.reportLimit.windowMs / 1000)}s、墨侍 ${config.agentLimit.max} 次/${Math.round(config.agentLimit.windowMs / 1000)}s、读 ${config.readLimit.max} 次/${Math.round(config.readLimit.windowMs / 1000)}s（按 IP）`
    : '已关闭（RATE_LIMIT=off，仅限本地/测试）'}`);
  const migration = app.store.migration ?? { attempted: false, imported: 0, skipped: 0 };
  lines.push(`  画卷     ${app.store.size()} 条${app.store.badLines() > 0 ? `（v1 JSONL 迁移跳过坏行 ${app.store.badLines()} 行）` : ''}`);
  if (migration.attempted) {
    lines.push(`  迁移     已从 v1 scrolls.jsonl 导入 ${migration.imported} 条（原文件保留）`);
  }
  lines.push('  按 Ctrl+C 停止');
  process.stdout.write(`${lines.join('\n')}\n`);
  sink.release();
  const startedAt = Date.now();
  app.log.info({ event: 'server.start', url, mode, version: SERVER_VERSION, nodeEnv: config.nodeEnv });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[ink-museum] 收到 ${signal}，正在优雅退出…`);
    const force = setTimeout(() => {
      console.error('[ink-museum] 退出超时，强制结束');
      process.exit(1);
    }, config.shutdownTimeoutMs);
    force.unref?.();
    try {
      await app.close();
      clearTimeout(force);
      app.log.info({ event: 'server.stop', signal, ms: Date.now() - startedAt });
      console.log('[ink-museum] 已退出（WAL 已 checkpoint）');
      process.exit(0);
    } catch (error) {
      console.error(`[ink-museum] 退出时出错：${error?.message ?? error}`);
      process.exit(1);
    }
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('uncaughtException', (error) => {
    console.error('[ink-museum] 未捕获异常：', error);
    process.exit(1);
  });
  process.on('unhandledRejection', (error) => {
    console.error('[ink-museum] 未处理的 Promise 拒绝：', error);
    process.exit(1);
  });
}

main().catch((error) => {
  console.error(`[ink-museum] 启动失败：${error?.message ?? error}`);
  if (error?.code === 'EADDRINUSE') {
    console.error(`  端口 ${process.env.PORT ?? DEFAULTS.port} 已被占用，可用 PORT 环境变量换一个。`);
  }
  process.exit(1);
});
