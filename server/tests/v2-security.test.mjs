// 墨馆后端 v2 · 安全测试（X-Request-Id / body 限制 / 限流 / 日志脱敏 / 错误不泄漏 / 注入）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELAXED_LIMITS,
  TEST_ADMIN_TOKEN,
  startTestApp,
  fetchJson,
  postJson,
  postScroll,
  samplePayload,
  screeningBody,
  clientHeaders,
  adminHeaders,
  createCapturingLogger,
  waitUntil,
  CLIENT_A
} from './helpers.mjs';
import { CSP_POLICY } from '../security.mjs';



test('X-Request-Id：所有响应都有；合法客户端值回显；非法值由服务器生成 UUID', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const health = await fetchJson(`${baseUrl}/api/health`);
  assert.match(health.headers.get('x-request-id'), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

  const echoed = await fetchJson(`${baseUrl}/api/health`, { headers: { 'x-request-id': 'trace-abc-12345678' } });
  assert.equal(echoed.headers.get('x-request-id'), 'trace-abc-12345678');

  const ignored = await fetchJson(`${baseUrl}/api/health`, { headers: { 'x-request-id': 'bad id<script>' } });
  assert.notEqual(ignored.headers.get('x-request-id'), 'bad id<script>');
  assert.match(ignored.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);

  const notFound = await fetchJson(`${baseUrl}/api/nope`);
  assert.equal(notFound.status, 404);
  assert.ok(notFound.headers.get('x-request-id'));
});

test('报告 body 上限 256KB → 413 payload_too_large', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const body = screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' });
  body.padding = 'x'.repeat(300 * 1024);
  const result = await postJson(`${baseUrl}/api/reports`, '', body);
  assert.equal(result.status, 413);
  assert.equal(result.body.error.code, 'payload_too_large');
});

test('画卷深嵌套（>4 层）→ 400 invalid_body；正常载荷不受影响', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const payload = samplePayload();
  payload.extra = { a: { b: { c: { d: { e: 1 } } } } };
  const deep = await postScroll(baseUrl, payload);
  assert.equal(deep.status, 400);
  assert.equal((await deep.json()).error.code, 'invalid_body');
  assert.equal((await postScroll(baseUrl, samplePayload())).status, 201);
});

test('报告限流默认 30/10min：REPORT_LIMIT_MAX=2 时第 3 次 429 + Retry-After', async (t) => {
  const { baseUrl } = await startTestApp(t, {
    env: { REPORT_LIMIT_MAX: '2' },
    limits: { save: RELAXED_LIMITS.save, read: RELAXED_LIMITS.read, agent: RELAXED_LIMITS.agent }
  });
  const body = screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' });
  assert.equal((await postJson(`${baseUrl}/api/reports`, '', body)).status, 201);
  assert.equal((await postJson(`${baseUrl}/api/reports`, '', body)).status, 201);
  const denied = await postJson(`${baseUrl}/api/reports`, '', body);
  assert.equal(denied.status, 429);
  assert.equal(denied.body.error.code, 'rate_limited');
  assert.ok(Number(denied.headers.get('retry-after')) >= 1);
});

test('日志脱敏：不记 body / clientId / note / admin token，只记方法路径状态与请求 ID', async (t) => {
  const logger = createCapturingLogger();
  const { baseUrl } = await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN },
    logger,
    limits: RELAXED_LIMITS
  });
  const noteMarker = '这是私密备注不要进日志';
  const result = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    generatedAt: '2026-01-01T06:00:00.000Z',
    note: noteMarker
  }), clientHeaders());
  assert.equal(result.status, 201);
  await fetchJson(`${baseUrl}/api/admin/stats`, { headers: adminHeaders() });
  assert.ok(
    await waitUntil(() => logger.lines.some((line) => line.includes('GET /api/admin/stats'))),
    '等待管理端请求日志落盘'
  );

  const joined = logger.lines.join('\n');
  assert.ok(joined.includes('POST /api/reports'), '应记录请求行');
  assert.ok(joined.includes('GET /api/admin/stats'), '应记录请求行');
  assert.equal(joined.includes(noteMarker), false, '日志不得包含备注原文');
  assert.equal(joined.includes(CLIENT_A), false, '日志不得包含 clientId');
  assert.equal(joined.includes(TEST_ADMIN_TOKEN), false, '日志不得包含管理令牌');
  assert.ok(joined.includes('rid='), '日志应带请求 ID');
});

test('错误响应不泄漏堆栈/内部细节；非法 JSON / 非 JSON Content-Type 语义正确', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const badJson = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...clientHeaders() },
    body: '{"kind":'
  });
  assert.equal(badJson.status, 400);
  const badJsonBody = await badJson.json();
  assert.equal(badJsonBody.error.code, 'invalid_json');
  assert.equal(JSON.stringify(badJsonBody).includes('at '), false);
  assert.equal('stack' in badJsonBody.error, false);

  const wrongType = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', ...clientHeaders() },
    body: 'kind=screening'
  });
  assert.equal(wrongType.status, 415);

  for (const pathname of ['/api/reports/not-found-id', '/api/reports/%00', '/api/reports/..%2fetc%2fpasswd']) {
    const response = await fetchJson(`${baseUrl}${pathname}`, { headers: clientHeaders() });
    assert.ok([400, 404].includes(response.status), pathname);
    assert.equal(response.text.includes('at Server'), false, pathname);
    assert.equal('stack' in (response.body?.error ?? {}), false, pathname);
  }
});

test('注入类参数被拒绝/无害：clientId 注入、format 注入、超大 limit 被截断', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const injection = await fetchJson(`${baseUrl}/api/reports`, {
    headers: { 'x-client-id': "im_x' OR '1'='1" }
  });
  assert.equal(injection.status, 400);
  assert.equal(injection.body.error.code, 'invalid_client_id');

  const created = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders());
  assert.equal(created.status, 201);
  const badFormat = await fetchJson(`${baseUrl}/api/reports/${created.body.id}/export?format=json;DROP`, { headers: clientHeaders() });
  assert.equal(badFormat.status, 400);
  assert.equal(badFormat.body.error.code, 'invalid_format');

  const bigLimit = await fetchJson(`${baseUrl}/api/reports?limit=999999`, { headers: clientHeaders() });
  assert.equal(bigLimit.status, 200);
  assert.ok(bigLimit.body.items.length <= 60);
});

test('v2 响应沿用安全头（CSP/nosniff/referrer/permissions）且 API 不缓存', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const created = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders());
  const list = await fetchJson(`${baseUrl}/api/reports`, { headers: clientHeaders() });
  assert.equal(list.headers.get('content-security-policy'), CSP_POLICY);
  // v2：本机自选音频用 blob:（本页对象 URL），CSP 需允许 media-src blob:；同时收紧 base-uri/form-action
  assert.match(list.headers.get('content-security-policy'), /media-src 'self' data: blob:/);
  assert.match(list.headers.get('content-security-policy'), /base-uri 'none'/);
  assert.match(list.headers.get('content-security-policy'), /form-action 'none'/);
  assert.equal(list.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(list.headers.get('referrer-policy'), 'no-referrer');
  assert.match(list.headers.get('permissions-policy'), /camera=\(\)/);
  assert.equal(list.headers.get('cache-control'), 'no-store');

  const exported = await fetch(`${baseUrl}/api/reports/${created.body.id}/export?format=csv`, { headers: clientHeaders() });
  assert.equal(exported.headers.get('content-security-policy'), CSP_POLICY);
  assert.equal(exported.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(exported.headers.get('cache-control'), 'no-store');
  await exported.text();
});

test('方法限制：export POST / admin purge GET / reports DELETE → 405 + Allow', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN }, limits: RELAXED_LIMITS });
  const created = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders());
  const exportPost = await fetch(`${baseUrl}/api/reports/${created.body.id}/export`, { method: 'POST', headers: clientHeaders() });
  assert.equal(exportPost.status, 405);
  assert.match(exportPost.headers.get('allow'), /GET/);

  const purgeGet = await fetch(`${baseUrl}/api/admin/purge`, { headers: adminHeaders() });
  assert.equal(purgeGet.status, 405);

  const deleteReports = await fetch(`${baseUrl}/api/reports`, { method: 'DELETE', headers: clientHeaders() });
  assert.equal(deleteReports.status, 405);
  assert.match(deleteReports.headers.get('allow'), /GET/);
});

test('未知 /api 路径统一 404 JSON；健康检查不参与限流仍可探活', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const unknown = await fetchJson(`${baseUrl}/api/unknown-endpoint`);
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'not_found');
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await fetchJson(`${baseUrl}/api/health`)).status, 200);
  }
});
test('静态托管 v2 资源：m4a 音频 audio/mp4、tones.css text/css、1h 缓存', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const audio = await fetch(`${baseUrl}/assets/audio/gaoshan-water.m4a`);
  assert.equal(audio.status, 200);
  assert.equal(audio.headers.get('content-type'), 'audio/mp4');
  assert.match(audio.headers.get('cache-control'), /max-age=3600/);
  assert.equal(audio.headers.get('x-content-type-options'), 'nosniff');
  await audio.arrayBuffer();

  const tones = await fetch(`${baseUrl}/css/tones.css`);
  assert.equal(tones.status, 200);
  assert.equal(tones.headers.get('content-type'), 'text/css; charset=utf-8');
  await tones.text();

  const webp = await fetch(`${baseUrl}/assets/bg/spring-wide.webp`);
  assert.equal(webp.headers.get('content-type'), 'image/webp');
  await webp.arrayBuffer();
});