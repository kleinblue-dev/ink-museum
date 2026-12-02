// 墨馆后端 v2.1 · 管理只读端点（安全事件 / 审计 / 报告）测试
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
  journeyBody,
  flaggedScreeningPayload,
  clientHeaders,
  adminHeaders
} from './helpers.mjs';

const VIEWER = adminHeaders(TEST_VIEWER_TOKEN);
const ENV = { ADMIN_TOKEN: TEST_ADMIN_TOKEN, ADMIN_VIEWER_TOKEN: TEST_VIEWER_TOKEN };

/** 造两份报告（一份带安全标记）+ 一条 agent 来源安全事件 + 一次审计 */
async function seed(t) {
  const ctx = await startTestApp(t, { env: ENV, limits: RELAXED_LIMITS });
  const base = ctx.baseUrl;
  const safe = await postJson(`${base}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders(CLIENT_A));
  const flagged = await postJson(`${base}/api/reports`, '', screeningBody({
    generatedAt: '2026-01-02T06:00:00.000Z',
    payload: flaggedScreeningPayload()
  }), clientHeaders(CLIENT_A));
  const journey = await postJson(`${base}/api/reports`, '', journeyBody({ generatedAt: '2026-01-03T06:00:00.000Z' }), clientHeaders(CLIENT_A));
  assert.equal(safe.status, 201);
  assert.equal(flagged.status, 201);
  assert.equal(journey.status, 201);
  ctx.app.store.insertSafetyEvent({
    reportId: null,
    clientHash: ctx.app.store.clientHashOf(CLIENT_A),
    createdAt: '2026-01-02T07:00:00.000Z',
    reasons: ['crisis_keyword'],
    source: 'agent'
  });
  await fetchJson(`${base}/api/admin/purge?before=1999-01-01T00:00:00.000Z`, { method: 'POST', headers: adminHeaders(TEST_ADMIN_TOKEN) });
  return { ctx, base, reports: [safe.body, flagged.body, journey.body] };
}

test('safety-events：2 条事件、source 各异、reasons 为枚举数组、无哈希与备注', async (t) => {
  const { base } = await seed(t);
  const result = await fetchJson(`${base}/api/admin/safety-events`, { headers: VIEWER });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('x-admin-role'), 'viewer');
  assert.equal(result.body.items.length, 2);
  assert.deepEqual(new Set(result.body.items.map((item) => item.source)), new Set(['report', 'agent']));
  assert.ok(result.body.items.every((item) => Array.isArray(item.reasons)));
  assert.ok(result.body.items.every((item) => /^[a-z0-9_]{1,64}$/i.test(item.reasons[0])));
  const text = JSON.stringify(result.body);
  assert.equal(text.includes('client_hash'), false);
  assert.equal(text.includes('这是私密备注'), false);
});

test('safety-events：source=report 只返回报告来源', async (t) => {
  const { base } = await seed(t);
  const result = await fetchJson(`${base}/api/admin/safety-events?source=report`, { headers: VIEWER });
  assert.equal(result.status, 200);
  assert.ok(result.body.items.length >= 1);
  assert.ok(result.body.items.every((item) => item.source === 'report'));
});

test('safety-events：since>until → 400 invalid_time；source=nope → 400 invalid_source', async (t) => {
  const { base } = await seed(t);
  const badTime = await fetchJson(`${base}/api/admin/safety-events?since=2026-02-01T00:00:00.000Z&until=2026-01-01T00:00:00.000Z`, { headers: VIEWER });
  assert.equal(badTime.status, 400);
  assert.equal(badTime.body.error.code, 'invalid_time');
  const badSource = await fetchJson(`${base}/api/admin/safety-events?source=nope`, { headers: VIEWER });
  assert.equal(badSource.status, 400);
  assert.equal(badSource.body.error.code, 'invalid_source');
});

test('audit：purge 后最新一条 admin_purge，target 含 before=，ipHashPrefix 8 位 hex', async (t) => {
  const { base } = await seed(t);
  const result = await fetchJson(`${base}/api/admin/audit`, { headers: VIEWER });
  assert.equal(result.status, 200);
  const latest = result.body.items[0];
  assert.equal(latest.action, 'admin_purge');
  assert.match(latest.target, /before=/);
  assert.match(latest.ipHashPrefix, /^[0-9a-f]{8}$/);
});

test('audit：action=admin_export 过滤；非法 action → 400 invalid_action', async (t) => {
  const { base } = await seed(t);
  const exported = await fetchJson(`${base}/api/admin/export?format=csv`, { headers: adminHeaders(TEST_ADMIN_TOKEN) });
  assert.equal(exported.status, 200);
  const filtered = await fetchJson(`${base}/api/admin/audit?action=admin_export`, { headers: VIEWER });
  assert.equal(filtered.status, 200);
  assert.ok(filtered.body.items.length >= 1);
  assert.ok(filtered.body.items.every((item) => item.action === 'admin_export'));
  const bad = await fetchJson(`${base}/api/admin/audit?action=nope`, { headers: VIEWER });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'invalid_action');
});

test('reports：safety=1 只返回安全标记报告，字段无 note/userNote/clientHash，含同意字段', async (t) => {
  const { base } = await seed(t);
  const result = await fetchJson(`${base}/api/admin/reports?safety=1`, { headers: VIEWER });
  assert.equal(result.status, 200);
  assert.ok(result.body.items.length >= 1);
  assert.ok(result.body.items.every((item) => item.safety === true));
  const text = JSON.stringify(result.body);
  for (const key of ['note', 'userNote', 'clientHash', 'report_json']) assert.equal(text.includes(key), false, key);
  assert.equal(typeof result.body.items[0].consentStore, 'boolean');
  assert.equal(typeof result.body.items[0].consentResearch, 'boolean');
  assert.ok(result.body.items[0].title);
});

test('reports：kind=journey 过滤；非法 kind/safety → 400', async (t) => {
  const { base } = await seed(t);
  const result = await fetchJson(`${base}/api/admin/reports?kind=journey`, { headers: VIEWER });
  assert.equal(result.status, 200);
  assert.ok(result.body.items.length >= 1);
  assert.ok(result.body.items.every((item) => item.kind === 'journey'));
  assert.equal((await fetchJson(`${base}/api/admin/reports?kind=nope`, { headers: VIEWER })).body.error.code, 'invalid_kind');
  assert.equal((await fetchJson(`${base}/api/admin/reports?safety=2`, { headers: VIEWER })).body.error.code, 'invalid_safety');
});

test('limit=500 截断为 200；limit=abc / 0 → 400 invalid_limit', async (t) => {
  const { base } = await seed(t);
  const capped = await fetchJson(`${base}/api/admin/audit?limit=500`, { headers: VIEWER });
  assert.equal(capped.status, 200);
  assert.ok(capped.body.items.length <= 200);
  for (const raw of ['abc', '0']) {
    const result = await fetchJson(`${base}/api/admin/audit?limit=${raw}`, { headers: VIEWER });
    assert.equal(result.status, 400);
    assert.equal(result.body.error.code, 'invalid_limit');
  }
});

test('cursor 翻页：limit=1 两次取到不同条目；cursor=bad → 400 invalid_cursor', async (t) => {
  const { base } = await seed(t);
  const extra = await fetchJson(`${base}/api/admin/export?format=csv`, { headers: adminHeaders(TEST_ADMIN_TOKEN) });
  assert.equal(extra.status, 200);
  const page1 = await fetchJson(`${base}/api/admin/audit?limit=1`, { headers: VIEWER });
  assert.equal(page1.status, 200);
  assert.equal(page1.body.items.length, 1);
  assert.ok(page1.body.nextCursor);
  const page2 = await fetchJson(`${base}/api/admin/audit?limit=1&cursor=${encodeURIComponent(page1.body.nextCursor)}`, { headers: VIEWER });
  assert.equal(page2.status, 200);
  assert.notEqual(page2.body.items[0].id, page1.body.items[0].id);
  const bad = await fetchJson(`${base}/api/admin/audit?cursor=bad`, { headers: VIEWER });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'invalid_cursor');
});

test('viewer 令牌可读全部三个只读端点；未配置令牌 404；无令牌 401', async (t) => {
  const configured = await seed(t);
  for (const pathname of ['/api/admin/safety-events', '/api/admin/audit', '/api/admin/reports']) {
    const result = await fetchJson(`${configured.base}${pathname}`, { headers: VIEWER });
    assert.equal(result.status, 200, pathname);
    assert.equal(result.headers.get('x-admin-role'), 'viewer');
  }
  const unconfigured = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  for (const pathname of ['/api/admin/safety-events', '/api/admin/audit', '/api/admin/reports']) {
    assert.equal((await fetchJson(`${unconfigured.baseUrl}${pathname}`)).status, 404, pathname);
  }
  const noToken = await fetchJson(`${configured.base}/api/admin/audit`);
  assert.equal(noToken.status, 401);
});
