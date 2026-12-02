// 墨馆后端 v2.1 · /api/health 浅检 / 深检 / 503 测试
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELAXED_LIMITS,
  TEST_ADMIN_TOKEN,
  TEST_VIEWER_TOKEN,
  startTestApp,
  fetchJson,
  postJson,
  screeningBody,
  readAudit,
  adminHeaders,
  createJsonCapturingLogger
} from './helpers.mjs';

test('浅检：原有字段值不变 + uptimeSec 整数 + checks.db=ok', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const { response, body } = await fetchJson(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'server');
  assert.equal(body.db, 'sqlite');
  assert.ok(body.version);
  assert.ok(body.serverVersion);
  assert.ok(body.contentVersion);
  assert.ok(body.features);
  assert.ok(body.time);
  assert.equal(Number.isInteger(body.uptimeSec), true);
  assert.equal(body.checks.db, 'ok');
  assert.equal(Object.prototype.hasOwnProperty.call(body, 'deep'), false);
  assert.equal(typeof body.features.consentVersion, 'string');
  assert.ok(Array.isArray(body.features.adminRoles));
  assert.equal(body.features.metrics, true);
});

test('数据库不可用 → 503 db_unavailable 且不泄漏细节', async (t) => {
  const ctx = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  ctx.app.store.close();
  const { response, body } = await fetchJson(`${ctx.baseUrl}/api/health`);
  assert.equal(response.status, 503);
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'db_unavailable');
  assert.equal(body.checks.db, 'fail');
});

test('?deep=1 无令牌 → 200 浅检 + X-Health-Depth: shallow，无 dbStats', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const { response, body } = await fetchJson(`${baseUrl}/api/health?deep=1`);
  assert.equal(response.status, 200);
  assert.equal(body.deep, false);
  assert.equal(response.headers.get('x-health-depth'), 'shallow');
  assert.equal(Object.prototype.hasOwnProperty.call(body, 'dbStats'), false);
});

test('?deep=1 viewer 令牌 → deep:true + role + dbStats + config，文本无敏感子串', async (t) => {
  const { baseUrl } = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN },
    limits: RELAXED_LIMITS
  });
  const { response, body, text } = await fetchJson(`${baseUrl}/api/health?deep=1`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(response.status, 200);
  assert.equal(body.deep, true);
  assert.equal(body.role, 'viewer');
  assert.equal(response.headers.get('x-health-depth'), 'deep');
  assert.equal(typeof body.dbStats.reports, 'number');
  assert.equal(typeof body.config.rateLimit, 'boolean');
  assert.equal(body.checks.disk, 'ok');
  assert.equal(typeof body.memory.rssBytes, 'number');
  assert.equal(text.includes('ADMIN'), false);
  assert.equal(text.includes('PEPPER'), false);
  assert.equal(text.includes('LLM_API'), false);
});

test('深检 dbStats：写入报告后 sizeBytes > 0，walBytes 为数字且 ≥ 0', async (t) => {
  const { baseUrl } = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN },
    limits: RELAXED_LIMITS
  });
  const created = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }));
  assert.equal(created.status, 201);
  const { response, body } = await fetchJson(`${baseUrl}/api/health?deep=1`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(response.status, 200);
  assert.equal(body.deep, true);
  assert.ok(body.dbStats.sizeBytes > 0, JSON.stringify(body.dbStats));
  assert.ok(Number.isFinite(body.dbStats.walBytes) && body.dbStats.walBytes >= 0);
  assert.ok(body.dbStats.reports >= 1);
});

test('?deep=1 错令牌 12 次：全部 200 浅检，审计 10 条 admin_auth_failed，桶满记录 ratelimit.blocked', async (t) => {
  const logger = createJsonCapturingLogger();
  const ctx = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN, LOG_FORMAT: 'json' },
    logger,
    limits: { ...RELAXED_LIMITS, adminAuth: { max: 10, windowMs: 900000 } }
  });
  for (let index = 0; index < 12; index += 1) {
    const { response, body } = await fetchJson(`${ctx.baseUrl}/api/health?deep=1`, { headers: adminHeaders('wrong-token') });
    assert.equal(response.status, 200);
    assert.equal(body.deep, false);
    assert.equal(response.headers.get('x-health-depth'), 'shallow');
  }
  const audit = await readAudit(ctx.dataDir);
  const failures = audit.filter((item) => item.action === 'admin_auth_failed');
  assert.equal(failures.length, 10);
  assert.ok(failures.every((item) => item.target === null));
  assert.ok(logger.byEvent('ratelimit.blocked').some((record) => record.bucket === 'adminAuth'));
});
