// 墨馆后端 v2.1 · 管理端双令牌 / 失败桶 / 审计测试
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELAXED_LIMITS,
  TEST_ADMIN_TOKEN,
  TEST_VIEWER_TOKEN,
  CLIENT_A,
  startTestApp,
  fetchJson,
  postJson,
  screeningBody,
  clientHeaders,
  adminHeaders,
  readAudit
} from './helpers.mjs';

const TIGHT = { ...RELAXED_LIMITS, adminAuth: { max: 10, windowMs: 900000 } };

test('仅 viewer：stats 可读且回显 viewer；export 写端点 404', async (t) => {
  const { baseUrl } = await startTestApp(t, {
    env: { ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN },
    limits: RELAXED_LIMITS
  });
  const stats = await fetchJson(`${baseUrl}/api/admin/stats`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(stats.status, 200);
  assert.equal(stats.headers.get('x-admin-role'), 'viewer');
  const exported = await fetchJson(`${baseUrl}/api/admin/export?format=csv`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(exported.status, 404);
  assert.equal(exported.body.error.code, 'not_found');
});

test('双令牌：purge 带 viewer → 401；带 admin → 200 且回显 admin', async (t) => {
  const { baseUrl } = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN },
    limits: RELAXED_LIMITS
  });
  const url = `${baseUrl}/api/admin/purge?before=2000-01-01T00:00:00.000Z`;
  const denied = await fetchJson(url, { method: 'POST', headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(denied.status, 401);
  const ok = await fetchJson(url, { method: 'POST', headers: adminHeaders(TEST_ADMIN_TOKEN) });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('x-admin-role'), 'admin');
});

test('同 IP 10 次错令牌后第 11 次 → 429 + Retry-After，审计恰 10 条且不写令牌', async (t) => {
  const ctx = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN },
    limits: TIGHT
  });
  for (let index = 0; index < 10; index += 1) {
    const result = await fetchJson(`${ctx.baseUrl}/api/admin/stats`, { headers: adminHeaders('wrong-token') });
    assert.equal(result.status, 401);
  }
  const blocked = await fetchJson(`${ctx.baseUrl}/api/admin/stats`, { headers: adminHeaders('wrong-token') });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'rate_limited');
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  assert.equal(blocked.headers.get('x-admin-role'), null);
  const audit = await readAudit(ctx.dataDir);
  assert.equal(audit.length, 10);
  assert.ok(audit.every((item) => item.action === 'admin_auth_failed' && item.target === null));
  assert.equal(JSON.stringify(audit).includes(TEST_ADMIN_TOKEN), false);
});

test('未配置令牌：管理端点 404，审计为空，adminAuth 桶为空', async (t) => {
  const ctx = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  for (const pathname of ['/api/admin/stats', '/api/admin/audit', '/api/admin/safety-events']) {
    const result = await fetchJson(`${ctx.baseUrl}${pathname}`);
    assert.equal(result.status, 404, pathname);
  }
  assert.deepEqual(await readAudit(ctx.dataDir), []);
  assert.equal(ctx.app.limiters.adminAuth.size, 0);
});

test('成功鉴权不计数：连续 20 次成功仍 200 且失败桶为空', async (t) => {
  const ctx = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN },
    limits: TIGHT
  });
  for (let index = 0; index < 20; index += 1) {
    assert.equal((await fetchJson(`${ctx.baseUrl}/api/admin/stats`, { headers: adminHeaders(TEST_ADMIN_TOKEN) })).status, 200);
  }
  assert.equal(ctx.app.limiters.adminAuth.size, 0);
  assert.deepEqual(await readAudit(ctx.dataDir), []);
});

test('只配 viewer 时错令牌 → 401 但不写审计（ADMIN_TOKEN 为空）', async (t) => {
  const ctx = await startTestApp(t, { env: { ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN }, limits: RELAXED_LIMITS });
  const result = await fetchJson(`${ctx.baseUrl}/api/admin/stats`, { headers: adminHeaders('wrong') });
  assert.equal(result.status, 401);
  assert.deepEqual(await readAudit(ctx.dataDir), []);
});

test('单报告导出：viewer 令牌 → 401（与错令牌同语义）', async (t) => {
  const { baseUrl } = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN },
    limits: RELAXED_LIMITS
  });
  const created = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders(CLIENT_A));
  assert.equal(created.status, 201);
  const denied = await fetchJson(`${baseUrl}/api/reports/${created.body.id}/export?format=json`, { headers: adminHeaders(TEST_VIEWER_TOKEN) });
  assert.equal(denied.status, 401);
  assert.equal(denied.body.error.code, 'unauthorized');
});

test('已配置 ADMIN_TOKEN 但无凭证 → 401 且计入失败桶', async (t) => {
  const ctx = await startTestApp(t, { env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN }, limits: RELAXED_LIMITS });
  const result = await fetchJson(`${ctx.baseUrl}/api/admin/stats`);
  assert.equal(result.status, 401);
  assert.equal(ctx.app.limiters.adminAuth.size, 1);
  const audit = await readAudit(ctx.dataDir);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].action, 'admin_auth_failed');
});
