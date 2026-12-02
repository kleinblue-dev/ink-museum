// 墨馆后端 · 结构化日志（零依赖）
// text 模式保持 v2.0 的可读行格式（http.access 逐字兼容旧断言），json 模式一行一条结构化事件。
// 硬约束：绝不记录 body、clientId 原文、note、对话、令牌、IP 原文、query string。
const LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40 });
const COMMON_KEYS = new Set(['ts', 'level', 'event', 'msg', 'rid']);
const STACK_EVENTS = new Set(['http.error']);

/**
 * 兼容三种调用形态：
 *   info('event.name', { ...fields })
 *   info({ event: 'event.name', ...fields })
 *   info('自由文本', ...args) → event='app.log'
 * @param {string} level
 * @param {unknown[]} args
 * @returns {Record<string, unknown>}
 */
export function recordFromArgs(level, args) {
  const list = Array.isArray(args) ? args : [];
  if (list.length > 0 && typeof list[0] === 'object' && list[0] !== null && !Array.isArray(list[0])) {
    return { ...list[0], level, event: typeof list[0].event === 'string' ? list[0].event : 'app.log' };
  }
  if (list.length >= 2 && typeof list[1] === 'object' && list[1] !== null && !Array.isArray(list[1])) {
    return { level, event: String(list[0]), ...list[1] };
  }
  return { level, event: 'app.log', msg: list.map((item) => String(item)).join(' ') };
}

function shortReasons(value) {
  if (!Array.isArray(value)) return '';
  return value.map((item) => String(item)).join(',');
}

/** 事件 → 可读消息（text 模式首段；旧测试依赖 http.access 的这一格式） */
export function msgFor(record) {
  const event = typeof record.event === 'string' ? record.event : 'app.log';
  const rid = record.rid === undefined || record.rid === null ? '' : String(record.rid);
  const ridSuffix = rid.length > 0 ? ` rid=${rid}` : '';
  switch (event) {
    case 'http.access':
      return `${record.method ?? ''} ${record.path ?? ''} ${record.status ?? ''} ${record.ms ?? 0}ms${ridSuffix}`;
    case 'http.error':
      return `http error status=${record.status ?? ''} code=${record.code ?? 'unknown'}${ridSuffix}`;
    case 'ratelimit.blocked':
      return `ratelimit blocked bucket=${record.bucket ?? '?'} retryAfter=${record.retryAfterSec ?? 0}s${ridSuffix}`;
    case 'admin.auth_failed':
      return `admin auth failed ipHashPrefix=${record.ipHashPrefix ?? ''}${ridSuffix}`;
    case 'admin.action':
      return `admin action=${record.action ?? ''} target=${record.target ?? ''}${ridSuffix}`;
    case 'safety.event':
      return `safety event source=${record.source ?? ''} reasons=${shortReasons(record.reasons)}${ridSuffix}`;
    case 'config.warn':
      return `config warn ${record.env ?? ''}: ${record.message ?? ''}${ridSuffix}`;
    case 'config.error':
      return `config error ${record.env ?? ''}: ${record.message ?? ''}${ridSuffix}`;
    case 'db.migrate':
      return `SQLite 迁移完成：user_version ${record.from ?? ''} → ${record.to ?? ''}`;
    case 'db.legacy_import':
      return `v1 JSONL 迁移：导入 ${record.imported ?? 0} 条，跳过 ${record.skipped ?? 0} 条`;
    case 'db.legacy_import_skipped':
      return `迁移跳过原因：${shortReasons(record.reasons)}`;
    case 'server.start':
      return `server start ${record.url ?? ''} mode=${record.mode ?? ''} version=${record.version ?? ''}`;
    case 'server.stop':
      return `server stop signal=${record.signal ?? ''} ms=${record.ms ?? 0}`;
    case 'app.error':
      return `未处理错误：${record.message ?? ''}${ridSuffix}`;
    case 'app.log':
    default:
      return typeof record.msg === 'string' ? record.msg : `${event}${ridSuffix}`;
  }
}

/** text 格式：一行事件；5xx 的 http.error 附缩进堆栈（便于排障，响应体仍无堆栈） */
export function formatText(record) {
  const message = msgFor(record);
  const stack = STACK_EVENTS.has(record.event) && Number(record.status) >= 500 && typeof record.stack === 'string'
    ? record.stack
    : '';
  const prefix = `[ink-museum] ${message}`;
  return stack.length > 0
    ? `${prefix}\n${stack.split('\n').map((line) => `    ${line}`).join('\n')}`
    : prefix;
}

/** json 格式：固定键顺序 ts/level/event/msg/rid，其余键按字母序；单行输出 */
export function formatJson(record) {
  const ordered = {};
  const base = {
    ts: typeof record.ts === 'string' ? record.ts : new Date(0).toISOString(),
    level: record.level ?? 'info',
    event: record.event ?? 'app.log',
    msg: msgFor(record),
    rid: record.rid === undefined || record.rid === null ? null : record.rid
  };
  for (const key of ['ts', 'level', 'event', 'msg', 'rid']) ordered[key] = base[key];
  const rest = Object.keys(record).filter((key) => !COMMON_KEYS.has(key)).sort();
  for (const key of rest) ordered[key] = record[key];
  return JSON.stringify(ordered);
}

/**
 * 创建 logger。out 是 Console 形状的 sink（测试可直接注入）。
 * @param {{format?: 'text'|'json', level?: 'debug'|'info'|'warn'|'error',
 *          out?: Console, now?: () => number}} [options]
 */
export function createLogger({ format = 'text', level = 'info', out = console, now = Date.now } = {}) {
  const mode = format === 'json' ? 'json' : 'text';
  const threshold = LEVELS[level] ?? LEVELS.info;
  const target = out ?? console;

  function enabled(name) {
    return (LEVELS[name] ?? LEVELS.info) >= threshold;
  }

  function emit(name, args) {
    if (!enabled(name)) return;
    const record = recordFromArgs(name, args);
    record.ts = new Date(now()).toISOString();
    if (record.rid === undefined) record.rid = null;
    const line = mode === 'json' ? formatJson(record) : formatText(record);
    const sink = name === 'error'
      ? target.error ?? target.warn ?? target.log
      : name === 'warn'
        ? target.warn ?? target.error ?? target.log
        : name === 'debug'
          ? target.debug ?? target.log
          : target.info ?? target.log;
    sink?.call(target, line);
  }

  return {
    format: mode,
    level: Object.keys(LEVELS).find((key) => LEVELS[key] === threshold) ?? 'info',
    enabled,
    debug: (...args) => emit('debug', args),
    info: (...args) => emit('info', args),
    warn: (...args) => emit('warn', args),
    error: (...args) => emit('error', args),
    log: (...args) => emit('info', args)
  };
}
