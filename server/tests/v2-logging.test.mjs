// 墨馆后端 v2.1 · 日志全链路集成测试（JSON / 静态 / 限流 / 5xx / debug 级）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELAXED_LIMITS,
  startTestApp,
  fetchJson,
  postJson,
  screeningBody,
  createCapturingLogger,
  createJsonCapturingLogger,
  waitUntil
} from './helpers.mjs';

test('LOG_FORMAT=json：400 请求产生 http.access + http.error 两条 JSON，rid 相同且无请求体', async (t) => {
  const logger = createJsonCapturingLogger();
  const { baseUrl } = await startTestApp(t, {
    env: { LOG_FORMAT: 'json' },
    logger,
    limits: RELAXED_LIMITS
  });
  const marker = '不该出现在日志里的私密备注';
  const result = await postJson(`${baseUrl}/api/reports`, '', {
    kind: 'screening',
    payload: { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 0], gad7: [1, 1, 2, 1, 0, 1, 1], durationMs: 180000 },
    consent: { store: false },
    note: marker
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, 'invalid_client_id');

  const access = logger.byEvent('http.access');
  const errors = logger.byEvent('http.error');
  assert.ok(access.some((record) => record.path === '/api/reports' && record.status === 400), JSON.stringify(access));
  const error = errors.find((record) => record.code === 'invalid_client_id');
  assert.ok(error, JSON.stringify(errors));
  const accessLine = access.find((record) => record.status === 400);
  assert.equal(error.rid, accessLine.rid);
  const joined = logger.lines.join('\n');
  assert.equal(joined.includes(marker), false);
  assert.equal(joined.includes('payload'), false);
});

test('限流 429 记录 ratelimit.blocked{bucket:"report"}', async (t) => {
  const logger = createJsonCapturingLogger();
  const { baseUrl } = await startTestApp(t, {
    env: { LOG_FORMAT: 'json', REPORT_LIMIT_MAX: '1' },
    logger,
    limits: { save: RELAXED_LIMITS.save, read: RELAXED_LIMITS.read, agent: RELAXED_LIMITS.agent, adminAuth: RELAXED_LIMITS.adminAuth }
  });
  const body = screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' });
  assert.equal((await postJson(`${baseUrl}/api/reports`, '', body)).status, 201);
  const denied = await postJson(`${baseUrl}/api/reports`, '', body);
  assert.equal(denied.status, 429);
  const blocks = logger.byEvent('ratelimit.blocked');
  assert.ok(blocks.some((record) => record.bucket === 'report'), JSON.stringify(blocks));
});

test('未预期异常 → 500：响应体无 stack，http.error 日志含 stack 与 rid', async (t) => {
  const logger = createJsonCapturingLogger();
  const ctx = await startTestApp(t, { env: { LOG_FORMAT: 'json' }, logger, limits: RELAXED_LIMITS });
  ctx.app.store.close();
  const result = await postJson(`${ctx.baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }));
  assert.equal(result.status, 500);
  assert.equal(result.body.error.code, 'internal_error');
  assert.equal(JSON.stringify(result.body).includes('stack'), false);
  const errors = logger.byEvent('http.error').filter((record) => record.status === 500);
  assert.ok(errors.length >= 1, JSON.stringify(logger.lines));
  assert.ok(typeof errors[0].stack === 'string' && errors[0].stack.length > 0);
  assert.ok(errors[0].rid);
});

test('/api/health 的访问日志为 debug 级，info 级不出现', async (t) => {
  const logger = createJsonCapturingLogger();
  const { baseUrl } = await startTestApp(t, {
    env: { LOG_FORMAT: 'json', LOG_LEVEL: 'debug' },
    logger,
    limits: RELAXED_LIMITS
  });
  for (let index = 0; index < 10; index += 1) assert.equal((await fetchJson(`${baseUrl}/api/health`)).status, 200);
  const infoHealth = logger.byLevel.info.filter((line) => line.includes('"event":"http.access"') && line.includes('/api/health'));
  assert.equal(infoHealth.length, 0);
  const debugHealth = logger.byLevel.debug.filter((line) => line.includes('"event":"http.access"'));
  assert.equal(debugHealth.length, 10);
});

test('text 格式静态路径也有 access 行（全路径覆盖）', async (t) => {
  const logger = createCapturingLogger();
  const { baseUrl } = await startTestApp(t, { env: {}, logger, limits: RELAXED_LIMITS });
  const response = await fetch(`${baseUrl}/js/app.js`);
  assert.equal(response.status, 200);
  await response.text();
  assert.ok(await waitUntil(() => logger.lines.some((line) => line.includes('GET /js/app.js'))), JSON.stringify(logger.lines));
  assert.ok(logger.lines.some((line) => line.includes('rid=')));
});
