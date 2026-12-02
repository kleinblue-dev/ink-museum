// 墨馆后端 v2.1 · /api/metrics 指标端点测试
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
  adminHeaders
} from './helpers.mjs';

const ENV = { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN };

test('未配置令牌 → 404；配置后无凭证 → 401；viewer → 200 且顶层键齐全', async (t) => {
  const off = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  assert.equal((await fetchJson(`${off.baseUrl}/api/metrics`)).status, 404);
  const on = await startTestApp(t, { env: ENV, limits: RELAXED_LIMITS });
  assert.equal((await fetchJson(`${on.baseUrl}/api/metrics`)).status, 401);
  const ok = await fetchJson(`${on.baseUrl}/api/metrics`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('x-admin-role'), 'viewer');
  for (const key of ['time', 'uptimeSec', 'http', 'rateLimit', 'admin', 'safety', 'dbStats', 'memory']) {
    assert.ok(Object.prototype.hasOwnProperty.call(ok.body, key), key);
  }
  assert.equal(typeof ok.body.http.requests, 'number');
  assert.equal(typeof ok.body.http.latencyMs.p95, 'number');
});

test('100 次 GET /api/scrolls 后 http.requests ≥ 100、p95 为数字、2xx ≥ 100', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: ENV, limits: RELAXED_LIMITS });
  for (let index = 0; index < 100; index += 1) {
    const response = await fetchJson(`${baseUrl}/api/scrolls`);
    assert.equal(response.status, 200);
  }
  const metrics = await fetchJson(`${baseUrl}/api/metrics`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(metrics.status, 200);
  assert.ok(metrics.body.http.requests >= 100, JSON.stringify(metrics.body.http));
  assert.ok(metrics.body.http.byStatus['2xx'] >= 100);
  assert.equal(typeof metrics.body.http.latencyMs.p95, 'number');
});

test('触发一次 429 与一次错令牌 → rateLimit.blockedByBucket 与 admin.authFailed 计数', async (t) => {
  const { baseUrl } = await startTestApp(t, {
    env: { ...ENV, REPORT_LIMIT_MAX: '1' },
    limits: { save: RELAXED_LIMITS.save, read: RELAXED_LIMITS.read, agent: RELAXED_LIMITS.agent, adminAuth: RELAXED_LIMITS.adminAuth }
  });
  const body = screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' });
  assert.equal((await postJson(`${baseUrl}/api/reports`, '', body)).status, 201);
  assert.equal((await postJson(`${baseUrl}/api/reports`, '', body)).status, 429);
  assert.equal((await fetchJson(`${baseUrl}/api/admin/stats`, { headers: adminHeaders('wrong') })).status, 401);
  const metrics = (await fetchJson(`${baseUrl}/api/metrics`, { headers: adminHeaders(TEST_VIEWER_TOKEN) })).body;
  assert.ok(metrics.rateLimit.blockedByBucket.report >= 1, JSON.stringify(metrics.rateLimit));
  assert.ok(metrics.admin.authFailed >= 1);
});

test('响应文本不含 IP 原文与任何请求路径字符串', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: ENV, limits: RELAXED_LIMITS });
  await fetchJson(`${baseUrl}/api/scrolls`);
  const result = await fetchJson(`${baseUrl}/api/metrics`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(result.text.includes('127.0.0.1'), false);
  assert.equal(result.text.includes('/api/scrolls'), false);
  assert.equal(result.text.includes('/api/metrics'), false);
});
