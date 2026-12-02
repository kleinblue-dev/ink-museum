// 墨馆后端 v2.1 · /api/clients/me 摘要与本人数据导出测试
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RELAXED_LIMITS,
  CLIENT_A,
  CLIENT_B,
  startTestApp,
  fetchJson,
  postJson,
  screeningBody,
  journeyBody,
  saveScroll,
  clientHeaders
} from './helpers.mjs';

async function seed(t) {
  const ctx = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  const base = ctx.baseUrl;
  const first = await postJson(`${base}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T06:00:00.000Z' }), clientHeaders(CLIENT_A));
  const second = await postJson(`${base}/api/reports`, '', journeyBody({ generatedAt: '2026-01-02T06:00:00.000Z' }), clientHeaders(CLIENT_A));
  await saveScroll(base, { clientId: CLIENT_A });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  return { ctx, base };
}

test('summary：本人报告 2 / 画卷 1 / 安全事件计数正确', async (t) => {
  const { base } = await seed(t);
  const result = await fetchJson(`${base}/api/clients/me`, { headers: clientHeaders(CLIENT_A) });
  assert.equal(result.status, 200);
  assert.equal(result.body.reports, 2);
  assert.equal(result.body.scrolls, 1);
  assert.equal(result.body.safetyEvents, 0);
});

test('export json：含 2 报告 1 画卷、附件文件名正确、无 clientId 原文与哈希字段', async (t) => {
  const { base } = await seed(t);
  const result = await fetchJson(`${base}/api/clients/me/export?format=json`, { headers: clientHeaders(CLIENT_A) });
  assert.equal(result.status, 200);
  assert.match(result.headers.get('content-disposition'), /ink-museum-my-data-\d{4}-\d{2}-\d{2}\.json/);
  assert.equal(result.body.reports.length, 2);
  assert.equal(result.body.scrolls.length, 1);
  assert.equal(result.body.app, 'ink-museum');
  assert.equal(result.body.schemaVersion, '2.1.1');
  assert.equal(result.body.reports[0].meta.id, result.body.reports[0].report.id);
  assert.equal(result.body.scrolls[0].image.type, 'webp');
  const text = JSON.stringify(result.body);
  assert.equal(text.includes(CLIENT_A), false);
  assert.equal(text.includes('clientIdHash'), false);
  assert.equal(text.includes('clientHash'), false);
  assert.equal(text.includes('data:image'), false);
  assert.equal(text.includes('messages'), false);
});

test('client B 无本人数据：summary 和 export 均为 0 且不泄漏 A 的存在性', async (t) => {
  const { base } = await seed(t);
  const summary = await fetchJson(`${base}/api/clients/me`, { headers: clientHeaders(CLIENT_B) });
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body, { reports: 0, scrolls: 0, safetyEvents: 0 });
  const exported = await fetchJson(`${base}/api/clients/me/export?format=json`, { headers: clientHeaders(CLIENT_B) });
  assert.equal(exported.status, 200);
  assert.equal(exported.body.reports.length, 0);
  assert.equal(exported.body.scrolls.length, 0);
});

test('缺少 X-Client-Id：summary 与 export 均 400 invalid_client_id', async (t) => {
  const { base } = await seed(t);
  for (const pathname of ['/api/clients/me', '/api/clients/me/export?format=json']) {
    const result = await fetchJson(`${base}${pathname}`);
    assert.equal(result.status, 400, pathname);
    assert.equal(result.body.error.code, 'invalid_client_id');
  }
});

test('format=csv：UTF-8 BOM + 与 flattenReportForCsv 一致的表头；xml → 400 invalid_format', async (t) => {
  const { base } = await seed(t);
  const csv = await fetchJson(`${base}/api/clients/me/export?format=csv`, { headers: clientHeaders(CLIENT_A) });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-disposition'), /ink-museum-my-data-\d{4}-\d{2}-\d{2}\.csv/);
  // fetch 的 text() 会按 UTF-8 规范吞掉 BOM，因此从原始字节单独校验 BOM
  assert.ok(csv.text.startsWith('report_id,kind,generated_at'));
  const raw = await fetch(`${base}/api/clients/me/export?format=csv`, { headers: clientHeaders(CLIENT_A) });
  const bytes = Buffer.from(await raw.arrayBuffer());
  assert.equal(bytes[0], 0xef);
  assert.equal(bytes[1], 0xbb);
  assert.equal(bytes[2], 0xbf);
  const bad = await fetchJson(`${base}/api/clients/me/export?format=xml`, { headers: clientHeaders(CLIENT_A) });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'invalid_format');
});

test('DELETE 幂等：先删再删 → 200 + 全 0', async (t) => {
  const { base } = await seed(t);
  const headers = clientHeaders(CLIENT_A);
  const first = await fetchJson(`${base}/api/clients/me`, { method: 'DELETE', headers });
  assert.equal(first.status, 200);
  assert.equal(first.body.deleted.reports, 2);
  assert.equal(first.body.deleted.scrolls, 1);
  const second = await fetchJson(`${base}/api/clients/me`, { method: 'DELETE', headers });
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.deleted, { reports: 0, scrolls: 0, safetyEvents: 0 });
});
