// 墨馆后端 v2.1 · 时间上界 / 区间 / 同意书版本校验测试
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELAXED_LIMITS,
  TEST_ADMIN_TOKEN,
  startTestApp,
  fetchJson,
  postJson,
  screeningBody,
  adminHeaders
} from './helpers.mjs';

const ENV = { ADMIN_TOKEN: TEST_ADMIN_TOKEN };

test('generatedAt 未来 1h → 400 invalid_time；未来 1min → 201', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const denied = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: future }));
  assert.equal(denied.status, 400);
  assert.equal(denied.body.error.code, 'invalid_time');
  const near = new Date(Date.now() + 60 * 1000).toISOString();
  assert.equal((await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: near }))).status, 201);
});

test('purge?before=未来 1 天 → 400 invalid_time；过去时间仍 200', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: ENV, limits: RELAXED_LIMITS });
  const future = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const denied = await fetchJson(`${baseUrl}/api/admin/purge?before=${encodeURIComponent(future)}`, {
    method: 'POST',
    headers: adminHeaders()
  });
  assert.equal(denied.status, 400);
  assert.equal(denied.body.error.code, 'invalid_time');
  const ok = await fetchJson(`${baseUrl}/api/admin/purge?before=1999-01-01T00:00:00.000Z`, {
    method: 'POST',
    headers: adminHeaders()
  });
  assert.equal(ok.status, 200);
});

test('admin/export?since=X&until=X-1s → 400 invalid_time', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: ENV, limits: RELAXED_LIMITS });
  const result = await fetchJson(`${baseUrl}/api/admin/export?since=2026-02-01T00:00:00.000Z&until=2026-01-31T23:59:59.000Z`, {
    headers: adminHeaders()
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, 'invalid_time');
});

test('consent.version 不符 → 400 invalid_consent；等于 CONSENT_VERSION → 201 且不落库', async (t) => {
  const ctx = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const bad = await postJson(`${ctx.baseUrl}/api/reports`, '', screeningBody({
    generatedAt: '2026-01-01T06:00:00.000Z',
    consent: { store: true, research: false, version: '1.9.0' }
  }));
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'invalid_consent');
  const ok = await postJson(`${ctx.baseUrl}/api/reports`, '', screeningBody({
    generatedAt: '2026-01-01T06:00:00.000Z',
    consent: { store: true, research: false, version: ctx.app.config.consentVersion }
  }));
  assert.equal(ok.status, 201);
  const row = ctx.app.store.getReport(ok.body.id);
  assert.equal(JSON.stringify(row).includes('"version"'), false);
});

test('consent.version 非字符串 → 400 invalid_consent', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  for (const version of [123, true, {}]) {
    const result = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
      generatedAt: '2026-01-01T06:00:00.000Z',
      consent: { store: true, research: false, version }
    }));
    assert.equal(result.status, 400, JSON.stringify(version));
    assert.equal(result.body.error.code, 'invalid_consent');
  }
});
