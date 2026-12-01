// 墨馆后端 v2 · 导出 / 删除 / 管理端测试（权限、去标识、BOM、purge、审计）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  RELAXED_LIMITS,
  TEST_ADMIN_TOKEN,
  startTestApp,
  fetchJson,
  postJson,
  saveScroll,
  screeningBody,
  journeyBody,
  validJourneyPayload,
  clientHeaders,
  adminHeaders,
  CLIENT_A,
  CLIENT_B,
  readReports,
  readSafetyEvents,
  readAudit,
  readRecords
} from './helpers.mjs';
import { flattenReportForCsv } from '../../js/assessment/report.js';

const FIXED = '2026-01-01T06:00:00.000Z';

async function adminApp(t, overrides = {}) {
  return await startTestApp(t, {
    env: { ADMIN_TOKEN: TEST_ADMIN_TOKEN },
    limits: RELAXED_LIMITS,
    ...overrides
  });
}

async function createReport(baseUrl, body = screeningBody({ generatedAt: FIXED }), headers = null) {
  const result = await postJson(`${baseUrl}/api/reports`, '', body, headers ?? clientHeaders());
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body;
}

test('GET /api/reports/:id/export?format=json：附件下载，内容等于落库报告', async (t) => {
  const { baseUrl } = await adminApp(t);
  const created = await createReport(baseUrl);
  const exported = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=json`, {
    headers: clientHeaders()
  });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get('content-type'), /application\/json/);
  assert.match(exported.headers.get('content-disposition'), /attachment; filename="ink-museum-report-/);
  const parsed = JSON.parse(await exported.text());
  assert.deepEqual(parsed, created.report);
});

test('GET export?format=csv：UTF-8 BOM + flattenReportForCsv 字段与取值', async (t) => {
  const { baseUrl } = await adminApp(t);
  const created = await createReport(baseUrl);
  const exported = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=csv`, {
    headers: clientHeaders()
  });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get('content-type'), /text\/csv; charset=utf-8/);
  const bytes = Buffer.from(await exported.arrayBuffer());
  assert.deepEqual(bytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]), 'CSV 必须带 UTF-8 BOM');
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  const expected = flattenReportForCsv(created.report);
  const headers = Object.keys(expected);
  const [headerLine, valueLine] = text.split(/\r?\n/).filter((line) => line.length > 0);
  assert.deepEqual(headerLine.split(','), headers);
  assert.equal(valueLine.split(',')[2], expected.generated_at);
  assert.match(valueLine, /^[0-9a-f-]{36},screening,/);
});

test('journey 报告导出 CSV 含 scene_id / ink 字段', async (t) => {
  const { baseUrl } = await adminApp(t);
  const created = await createReport(baseUrl, journeyBody({ generatedAt: FIXED }));
  const exported = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=csv`, {
    headers: clientHeaders()
  });
  const text = (await exported.text()).replace(/^\uFEFF/, '');
  assert.ok(text.includes(validJourneyPayload().sceneId));
  assert.ok(text.includes(',240000'));
});

test('导出权限：admin token 可跨 client；其他 client 404；缺 client 头 400；format 非法 400', async (t) => {
  const { baseUrl } = await adminApp(t);
  const created = await createReport(baseUrl);
  const adminExport = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=json`, {
    headers: adminHeaders()
  });
  assert.equal(adminExport.status, 200);

  const otherClient = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=json`, {
    headers: clientHeaders(CLIENT_B)
  });
  assert.equal(otherClient.status, 404);

  const noClient = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=json`);
  assert.equal(noClient.status, 400);
  assert.equal((await noClient.json()).error.code, 'invalid_client_id');

  const badFormat = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=xml`, {
    headers: clientHeaders()
  });
  assert.equal(badFormat.status, 400);
  assert.equal((await badFormat.json()).error.code, 'invalid_format');

  const badToken = await fetch(`${baseUrl}/api/reports/${created.id}/export?format=json`, {
    headers: adminHeaders('wrong-token')
  });
  assert.equal(badToken.status, 401);
});

test('DELETE /api/clients/me：删除该 client 的 reports/scrolls/图片，其他 client 不受影响', async (t) => {
  const { baseUrl, dataDir } = await adminApp(t);
  const scrollA = await saveScroll(baseUrl, { clientId: CLIENT_A });
  const reportA = await createReport(baseUrl);
  const reportB = await createReport(baseUrl, screeningBody({ clientId: CLIENT_B, generatedAt: FIXED }), clientHeaders(CLIENT_B));

  const deleted = await fetchJson(`${baseUrl}/api/clients/me`, { method: 'DELETE', headers: clientHeaders() });
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.body.deleted, { reports: 1, scrolls: 1, safetyEvents: 0 });

  const listA = await fetchJson(`${baseUrl}/api/reports`, { headers: clientHeaders() });
  assert.equal(listA.body.total, 0);
  assert.equal((await fetchJson(`${baseUrl}/api/reports/${reportA.id}`, { headers: clientHeaders() })).status, 404);
  const listB = await fetchJson(`${baseUrl}/api/reports`, { headers: clientHeaders(CLIENT_B) });
  assert.equal(listB.body.total, 1);
  assert.equal(listB.body.items[0].id, reportB.id);

  const images = await readdir(path.join(dataDir, 'images'));
  assert.equal(images.includes(`${scrollA.id}.webp`), false, '删除后图片文件也要清掉');
  const scrolls = await readRecords(dataDir);
  assert.equal(scrolls.length, 0);
});

test('DELETE /api/clients/me：连带删除 safety_events（保留其他 client 的安全计数）', async (t) => {
  const { baseUrl, dataDir } = await adminApp(t);
  const flaggedA = await createReport(baseUrl, screeningBody({
    generatedAt: FIXED,
    payload: { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 2], gad7: [1, 1, 2, 1, 0, 1, 1], sleep: 2, durationMs: 180000 }
  }));
  assert.ok(flaggedA.report.safety.flag);
  const flaggedB = await createReport(baseUrl, screeningBody({
    clientId: CLIENT_B,
    generatedAt: FIXED,
    payload: { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 2], gad7: [1, 1, 2, 1, 0, 1, 1], sleep: 2, durationMs: 180000 }
  }), clientHeaders(CLIENT_B));
  assert.equal((await readSafetyEvents(dataDir)).length, 2);

  const deleted = await fetchJson(`${baseUrl}/api/clients/me`, { method: 'DELETE', headers: clientHeaders() });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.deleted.safetyEvents, 1);
  const events = await readSafetyEvents(dataDir);
  assert.equal(events.length, 1);
  assert.equal(events[0].reportId, flaggedB.id, '剩余安全事件属于 client B');
  assert.equal((await readReports(dataDir)).length, 1);
});

test('DELETE 缺 X-Client-Id → 400', async (t) => {
  const { baseUrl } = await adminApp(t);
  const response = await fetchJson(`${baseUrl}/api/clients/me`, { method: 'DELETE' });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'invalid_client_id');
});

test('ADMIN_TOKEN 为空：管理端三接口一律 404（不暴露端点）', async (t) => {
  const { baseUrl } = await startTestApp(t, { env: {}, limits: RELAXED_LIMITS });
  for (const [method, url] of [
    ['GET', '/api/admin/stats'],
    ['GET', '/api/admin/export?format=jsonl'],
    ['POST', '/api/admin/purge?before=2026-01-01T00:00:00.000Z']
  ]) {
    const response = await fetchJson(`${baseUrl}${url}`, { method, headers: adminHeaders() });
    assert.equal(response.status, 404, url);
    assert.equal(response.body.error.code, 'not_found');
  }
});

test('管理端鉴权：无 token / 错 token → 401；正确 token → 200', async (t) => {
  const { baseUrl } = await adminApp(t);
  assert.equal((await fetchJson(`${baseUrl}/api/admin/stats`)).status, 401);
  assert.equal((await fetchJson(`${baseUrl}/api/admin/stats`, { headers: adminHeaders('nope') })).status, 401);
  const ok = await fetchJson(`${baseUrl}/api/admin/stats`, { headers: adminHeaders() });
  assert.equal(ok.status, 200);
  // X-Admin-Token 也接受
  const viaHeader = await fetchJson(`${baseUrl}/api/admin/stats`, { headers: { 'x-admin-token': TEST_ADMIN_TOKEN } });
  assert.equal(viaHeader.status, 200);
});

test('GET /api/admin/stats：计数正确且不含 PII', async (t) => {
  const { baseUrl } = await adminApp(t);
  await saveScroll(baseUrl, { clientId: CLIENT_A });
  await createReport(baseUrl);
  await createReport(baseUrl, screeningBody({ clientId: CLIENT_B, generatedAt: FIXED }), clientHeaders(CLIENT_B));
  const stats = await fetchJson(`${baseUrl}/api/admin/stats`, { headers: adminHeaders() });
  assert.equal(stats.status, 200);
  assert.equal(stats.body.scrolls, 1);
  assert.equal(stats.body.reports, 2);
  assert.equal(stats.body.screeningReports, 2);
  assert.equal(stats.body.journeyReports, 0);
  assert.equal(stats.body.sessions, 2);
  assert.equal(stats.body.db, 'sqlite');
  const raw = JSON.stringify(stats.body);
  assert.equal(raw.includes(CLIENT_A), false);
  assert.equal(raw.includes(CLIENT_B), false);
});

test('GET /api/admin/export jsonl：只含 consent_research=1 且 store=1 的去标识报告', async (t) => {
  const { baseUrl } = await adminApp(t);
  const consented = await createReport(baseUrl, screeningBody({
    generatedAt: FIXED,
    consent: { store: true, research: true },
    note: '研究同意者的备注'
  }));
  await createReport(baseUrl, screeningBody({
    clientId: CLIENT_B,
    generatedAt: FIXED
  }), clientHeaders(CLIENT_B));
  const exported = await fetch(`${baseUrl}/api/admin/export?format=jsonl`, { headers: adminHeaders() });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get('content-type'), /ndjson/);
  assert.match(exported.headers.get('content-disposition'), /attachment; filename="ink-museum-research-/);
  const lines = (await exported.text()).split('\n').filter((line) => line.length > 0);
  assert.equal(lines.length, 1);
  const row = JSON.parse(lines[0]);
  assert.equal(row.report_id, consented.id);
  assert.equal(row.phq9_total, 10);
  for (const key of ['client_hash', 'clientHash', 'note', 'user_note', 'userNote']) {
    assert.equal(key in row, false, `admin 导出不得含 ${key}`);
  }
  assert.equal(lines[0].includes(CLIENT_A), false);
  assert.equal(lines[0].includes('研究同意者的备注'), false);
});

test('GET /api/admin/export csv：BOM + 表头；since/until 过滤与非法时间', async (t) => {
  const { baseUrl } = await adminApp(t);
  const oldReport = await createReport(baseUrl, screeningBody({
    generatedAt: '2026-01-01T00:00:00.000Z',
    consent: { store: true, research: true }
  }));
  const newReport = await createReport(baseUrl, screeningBody({
    generatedAt: '2026-06-01T00:00:00.000Z',
    consent: { store: true, research: true }
  }));

  const all = await fetch(`${baseUrl}/api/admin/export?format=csv`, { headers: adminHeaders() });
  const allBytes = Buffer.from(await all.arrayBuffer());
  assert.deepEqual(allBytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
  const allText = allBytes.toString('utf8').replace(/^\uFEFF/, '');
  assert.match(allText.split('\n')[0], /^report_id,kind,generated_at/);
  assert.ok(allText.includes(oldReport.id));
  assert.ok(allText.includes(newReport.id));

  const since = await fetch(`${baseUrl}/api/admin/export?format=jsonl&since=2026-03-01T00:00:00.000Z`, { headers: adminHeaders() });
  const sinceLines = (await since.text()).split('\n').filter((line) => line.length > 0);
  assert.equal(sinceLines.length, 1);
  assert.equal(JSON.parse(sinceLines[0]).report_id, newReport.id);

  const until = await fetch(`${baseUrl}/api/admin/export?format=jsonl&until=2026-02-01T00:00:00.000Z`, { headers: adminHeaders() });
  const untilLines = (await until.text()).split('\n').filter((line) => line.length > 0);
  assert.equal(untilLines.length, 1);
  assert.equal(JSON.parse(untilLines[0]).report_id, oldReport.id);

  assert.equal((await fetchJson(`${baseUrl}/api/admin/export?format=xml`, { headers: adminHeaders() })).status, 400);
  assert.equal((await fetchJson(`${baseUrl}/api/admin/export?since=nope`, { headers: adminHeaders() })).status, 400);
});

test('POST /api/admin/purge：按 before 清理过期报告，保留安全计数并写审计', async (t) => {
  const { baseUrl, dataDir } = await adminApp(t);
  const expired = await createReport(baseUrl, screeningBody({
    generatedAt: '2020-01-01T00:00:00.000Z',
    payload: { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 2], gad7: [1, 1, 2, 1, 0, 1, 1], sleep: 2, durationMs: 180000 }
  }));
  const fresh = await createReport(baseUrl, screeningBody({ generatedAt: '2026-06-01T00:00:00.000Z' }));
  const beforePurge = await readSafetyEvents(dataDir);
  assert.equal(beforePurge.length, 1);

  const purge = await postJson(`${baseUrl}/api/admin/purge?before=2021-01-01T00:00:00.000Z`, '', {}, adminHeaders());
  assert.equal(purge.status, 200);
  assert.deepEqual(purge.body.deleted, { reports: 1 });
  assert.equal(purge.body.retained.safetyEvents, 1);

  const rows = await readReports(dataDir);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, fresh.id);
  assert.equal(rows.some((row) => row.id === expired.id), false);
  const events = await readSafetyEvents(dataDir);
  assert.equal(events.length, 1, 'purge 不清安全计数');

  const audits = await readAudit(dataDir);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'admin_purge');
  assert.match(audits[0].ipHash, /^[0-9a-f]{32}$/);
  assert.equal(JSON.stringify(audits[0]).includes('127.0.0.1'), false, '审计只存 ip_hash');
});

test('purge 缺 / 非法 before → 400 invalid_time', async (t) => {
  const { baseUrl } = await adminApp(t);
  for (const url of ['/api/admin/purge', '/api/admin/purge?before=nope']) {
    const response = await postJson(`${baseUrl}${url}`, '', {}, adminHeaders());
    assert.equal(response.status, 400, url);
    assert.equal(response.body.error.code, 'invalid_time');
  }
});

test('admin_audit：admin export 也写审计；method 错 → 405', async (t) => {
  const { baseUrl, dataDir } = await adminApp(t);
  await createReport(baseUrl, screeningBody({ generatedAt: FIXED, consent: { store: true, research: true } }));
  const exported = await fetch(`${baseUrl}/api/admin/export?format=jsonl`, { headers: adminHeaders() });
  assert.equal(exported.status, 200);
  await exported.text();
  const audits = await readAudit(dataDir);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, 'admin_export');
  assert.match(audits[0].target, /format=jsonl;count=1/);

  const wrongMethod = await fetch(`${baseUrl}/api/admin/stats`, { method: 'POST', headers: adminHeaders() });
  assert.equal(wrongMethod.status, 405);
  assert.match(wrongMethod.headers.get('allow'), /GET/);
});
test('admin export 空结果：CSV 仍输出 BOM + 表头；jsonl 为空文件', async (t) => {
  const { baseUrl } = await adminApp(t);
  const csv = await fetch(`${baseUrl}/api/admin/export?format=csv`, { headers: adminHeaders() });
  assert.equal(csv.status, 200);
  const bytes = Buffer.from(await csv.arrayBuffer());
  assert.deepEqual(bytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '').trim();
  assert.equal(text, 'report_id,kind,generated_at,phq9_total,gad7_total,safety_flag,advice_tier,emotion_pre,emotion_post,scene_id,ink_strokes,ink_stamps,ink_ms');

  const jsonl = await fetch(`${baseUrl}/api/admin/export?format=jsonl`, { headers: adminHeaders() });
  assert.equal(jsonl.status, 200);
  assert.equal(await jsonl.text(), '');
});