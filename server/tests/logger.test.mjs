// 墨馆后端 v2.1 · 结构化日志纯函数测试
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLogger, formatJson, formatText, msgFor, recordFromArgs } from '../logger.mjs';

function makeOut() {
  const lines = [];
  return {
    lines,
    log: (...args) => lines.push(args.join(' ')),
    info: (...args) => lines.push(args.join(' ')),
    warn: (...args) => lines.push(args.join(' ')),
    error: (...args) => lines.push(args.join(' '))
  };
}

test('formatText：http.access 逐字保留旧格式（GET /api/reports 400 3ms rid=...）', () => {
  const line = formatText({ level: 'info', event: 'http.access', method: 'GET', path: '/api/reports', status: 400, ms: 3, rid: 'rid-1' });
  assert.equal(line, '[ink-museum] GET /api/reports 400 3ms rid=rid-1');
  assert.match(line, /GET \/api\/reports 400 3ms rid=/);
});

test('formatJson：一行可解析，固定键序 ts/level/event/msg/rid', () => {
  const record = { ts: '2026-12-02T10:00:00.123Z', level: 'info', event: 'http.access', msg: 'done', rid: 'rid-1', method: 'GET', path: '/api/reports', status: 200, ms: 3 };
  const line = formatJson(record);
  const parsed = JSON.parse(line);
  assert.equal(line.includes('\n'), false);
  for (const key of ['ts', 'level', 'event', 'msg', 'rid']) assert.ok(Object.prototype.hasOwnProperty.call(parsed, key), key);
  assert.deepEqual(Object.keys(parsed).slice(0, 5), ['ts', 'level', 'event', 'msg', 'rid']);
  assert.equal(parsed.event, 'http.access');
  assert.equal(parsed.msg, msgFor(record));
});

test('recordFromArgs：三种调用形态归一为统一记录', () => {
  assert.deepEqual(recordFromArgs('info', ['http.access', { method: 'GET' }]), { level: 'info', event: 'http.access', method: 'GET' });
  assert.deepEqual(recordFromArgs('warn', [{ event: 'agent.fallback', reason: 'x' }]), { event: 'agent.fallback', reason: 'x', level: 'warn' });
  assert.deepEqual(recordFromArgs('info', ['自由文本', 1]), { level: 'info', event: 'app.log', msg: '自由文本 1' });
});

test('LOG_LEVEL=warn：info 不输出，warn 输出', () => {
  const out = makeOut();
  const logger = createLogger({ level: 'warn', out });
  logger.info('http.access', { method: 'GET', path: '/x', status: 200, ms: 1, rid: 'r' });
  logger.warn({ event: 'admin.auth_failed', ipHashPrefix: 'deadbeef', rid: 'r' });
  assert.equal(out.lines.length, 1);
  assert.match(out.lines[0], /admin auth failed ipHashPrefix=deadbeef/);
  assert.equal(logger.enabled('info'), false);
  assert.equal(logger.enabled('warn'), true);
});

test('对象参数（agent safeLog 形态）被当作结构化记录；enabled 与 format 暴露正确', () => {
  const out = makeOut();
  const logger = createLogger({ format: 'json', level: 'debug', out });
  logger.warn({ event: 'agent.load_failed', reason: 'boom' });
  const record = JSON.parse(out.lines[0]);
  assert.equal(record.event, 'agent.load_failed');
  assert.equal(record.reason, 'boom');
  assert.equal(record.level, 'warn');
  assert.equal(record.rid, null);
  assert.equal(logger.format, 'json');
  assert.equal(logger.enabled('debug'), true);
});

test('5xx http.error 的 text 格式附堆栈，响应体不受影响', () => {
  const out = makeOut();
  const logger = createLogger({ level: 'info', out });
  logger.error('http.error', { status: 500, code: 'internal_error', rid: 'rid-9', stack: 'Error: x\n    at foo (app.mjs:1:1)' });
  assert.match(out.lines[0], /http error status=500 code=internal_error rid=rid-9/);
  assert.match(out.lines[0], /    Error: x/);
});
