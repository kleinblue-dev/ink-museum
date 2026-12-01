// 墨馆后端 v2 · 报告 API 测试（POST/GET、consent 组合、校验、安全 flag、隔离、趋势、确定性）
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT,
  RELAXED_LIMITS,
  startTestApp,
  fetchJson,
  postJson,
  screeningBody,
  journeyBody,
  validScreeningPayload,
  validJourneyPayload,
  flaggedScreeningPayload,
  clientHeaders,
  CLIENT_A,
  CLIENT_B,
  readReports,
  readSafetyEvents
} from './helpers.mjs';
import { evaluateAssessment } from '../../js/assessment/scales.js';
import { buildScreeningReport } from '../../js/assessment/report.js';

const FIXED_GENERATED_AT = '2026-01-01T06:00:00.000Z';

async function reportsApp(t, overrides = {}) {
  return await startTestApp(t, { env: {}, limits: RELAXED_LIMITS, ...overrides });
}

test('POST /api/reports screening：201 落库，报告与共享模块逐字段一致（确定性）', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const payload = validScreeningPayload();
  const result = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ payload, generatedAt: FIXED_GENERATED_AT }));
  assert.equal(result.status, 201);
  assert.equal(result.body.stored, true);
  assert.match(result.body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

  const assessment = evaluateAssessment(payload);
  const expected = buildScreeningReport({
    assessment,
    clientRef: null,
    generatedAt: FIXED_GENERATED_AT,
    reportId: result.body.id,
    history: [],
    contentVersion: CONTENT.version
  });
  assert.deepEqual(result.body.report, expected);
  assert.equal(result.body.report.safety.flag, false);

  const rows = await readReports(dataDir);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, result.body.id);
  assert.equal(rows[0].kind, 'screening');
  assert.match(rows[0].clientHash, /^[0-9a-f]{32}$/);
  assert.equal(JSON.stringify(rows[0]).includes(CLIENT_A), false, '报告表不得存原始 clientId');
  assert.equal(rows[0].generatedAt, FIXED_GENERATED_AT);
});

test('consent：store=false → 200 只算不存（id=null，DB 无行）；缺省即不存', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const noStore = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    consent: { store: false, research: false },
    generatedAt: FIXED_GENERATED_AT
  }));
  assert.equal(noStore.status, 200);
  assert.equal(noStore.body.stored, false);
  assert.equal(noStore.body.id, null);
  assert.equal(noStore.body.report.id, null);
  assert.equal(noStore.body.report.scales.phq9.total, 10);
  assert.equal((await readReports(dataDir)).length, 0);

  const noConsent = screeningBody({ generatedAt: FIXED_GENERATED_AT });
  delete noConsent.consent;
  const body = await fetchJson(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...clientHeaders() },
    body: JSON.stringify(noConsent)
  });
  assert.equal(body.status, 200);
  assert.equal(body.body.stored, false);
  assert.equal((await readReports(dataDir)).length, 0);
});

test('consent：research=true 需 store=true；research=true 落库 consent_research=1', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const invalid = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    consent: { store: false, research: true }
  }));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'invalid_consent');

  const ok = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    consent: { store: true, research: true },
    generatedAt: FIXED_GENERATED_AT
  }));
  assert.equal(ok.status, 201);
  const rows = await readReports(dataDir);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].consentStore, true);
  assert.equal(rows[0].consentResearch, true);
});

test('screening 非法输入 → 400 invalid_assessment', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const cases = [
    { phq9: [1, 2, 1], gad7: [1, 1, 2, 1, 0, 1, 1], sleep: 2, durationMs: 180000 },
    { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 0], gad7: [1, 1, 2, 1, 0, 1, 4], sleep: 2, durationMs: 180000 },
    { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 0], gad7: [1, 1, 2, 1, 0, 1, 1], sleep: 9, durationMs: 180000 },
    { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 0], gad7: [1, 1, 2, 1, 0, 1, 1], sleep: 2, durationMs: 3 * 60 * 60 * 1000 },
    { phq9: [1, 2, 1, 2, 1, 0, 2, 1, 0], gad7: [1, 1, 2, 1, 0, 1, 1], sleep: 2 }
  ];
  for (const payload of cases) {
    const result = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ payload }));
    assert.equal(result.status, 400, JSON.stringify(payload));
    assert.equal(result.body.error.code, 'invalid_assessment');
  }
  assert.equal((await readReports(dataDir)).length, 0);
});

test('screening item9>0：仍 201，报告 safety.flag=true、tier=urgent，并记 safety_events（不存原文）', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const result = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    payload: flaggedScreeningPayload(),
    generatedAt: FIXED_GENERATED_AT
  }));
  assert.equal(result.status, 201);
  assert.equal(result.body.report.safety.flag, true);
  assert.deepEqual(result.body.report.safety.reasons, ['phq9_item9']);
  assert.equal(result.body.report.safety.tier, 'urgent');
  assert.ok(result.body.report.narrative.advice.length > 0);

  const events = await readSafetyEvents(dataDir);
  assert.equal(events.length, 1);
  assert.equal(events[0].reportId, result.body.id);
  assert.deepEqual(events[0].reasons, ['phq9_item9']);
  assert.equal(events[0].source, 'report');
});

test('screening 备注含危机词 → safety flag（note_crisis），备注落库并截断 ≤80 字', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const longNote = `最近很乱 ${'想死'.repeat(60)}`;
  const result = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    note: longNote,
    generatedAt: FIXED_GENERATED_AT
  }));
  assert.equal(result.status, 201);
  assert.equal(result.body.report.safety.flag, true);
  assert.ok(result.body.report.safety.reasons.includes('note_crisis'));
  assert.ok(result.body.report.note.length <= 80);
  const rows = await readReports(dataDir);
  assert.equal(rows[0].userNote.length <= 80, true);
  assert.equal(JSON.stringify(rows[0]).includes('最近很乱'), true);
});

test('POST /api/reports journey：201 落库，kind/journey/心境字段正确', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const payload = validJourneyPayload();
  const result = await postJson(`${baseUrl}/api/reports`, '', journeyBody({ payload, generatedAt: FIXED_GENERATED_AT }));
  assert.equal(result.status, 201);
  assert.equal(result.body.stored, true);
  const report = result.body.report;
  assert.equal(report.kind, 'journey');
  assert.equal(report.generatedAt, FIXED_GENERATED_AT);
  assert.equal(report.journey.sceneId, payload.sceneId);
  assert.deepEqual(report.journey.ink, payload.ink);
  assert.equal(report.journey.minutes, 4);
  assert.equal(report.emotion.pre.id, 'tense');
  assert.equal(report.emotion.post.id, 'still');
  assert.equal(report.emotion.shifted, true);
  assert.equal(report.scales, null);
  const rows = await readReports(dataDir);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'journey');
  assert.equal(rows[0].durationMs, payload.ink.ms);
});

test('journey 非法：sceneId / ink / lineAnswer / mood / emotion → 400 invalid_journey', async (t) => {
  const { baseUrl } = await reportsApp(t);
  const bad = [
    { sceneId: 'not-a-scene' },
    { ink: { strokes: -1, stamps: 0, ms: 0 } },
    { ink: { strokes: 0, stamps: 0 } },
    { lineAnswer: 'nope' },
    { mood: 'nope' },
    { emotionPre: 'not-an-emotion' },
    { valence: 9 }
  ];
  for (const overrides of bad) {
    const payload = validJourneyPayload(overrides);
    const result = await postJson(`${baseUrl}/api/reports`, '', journeyBody({ payload }));
    assert.equal(result.status, 400, JSON.stringify(overrides));
    assert.equal(result.body.error.code, 'invalid_journey');
  }
});

test('journey 备注危机词 → safety.flag=true，并记 safety_events（source=report）', async (t) => {
  const { baseUrl, dataDir } = await reportsApp(t);
  const result = await postJson(`${baseUrl}/api/reports`, '', journeyBody({
    note: '今晚有点撑不住，想过结束生命',
    generatedAt: FIXED_GENERATED_AT
  }));
  assert.equal(result.status, 201);
  assert.equal(result.body.report.safety.flag, true);
  assert.deepEqual(result.body.report.safety.reasons, ['note_crisis']);
  const events = await readSafetyEvents(dataDir);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].reasons, ['note_crisis']);
});

test('X-Client-Id：缺失/格式错 → 400；header 与 body 不一致 → 400；body.clientId 可兜底', async (t) => {
  const { baseUrl } = await reportsApp(t);
  const noClient = screeningBody({ clientId: undefined, generatedAt: FIXED_GENERATED_AT });
  delete noClient.clientId;
  const missing = await postJson(`${baseUrl}/api/reports`, '', noClient);
  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.code, 'invalid_client_id');

  const malformed = await postJson(`${baseUrl}/api/reports`, '', screeningBody(), { 'x-client-id': 'im_BAD' });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'invalid_client_id');

  const mismatch = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ clientId: CLIENT_B }), clientHeaders(CLIENT_A));
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.body.error.code, 'invalid_client_id');

  // 只给 body.clientId（不带 header）→ 允许
  const bodyOnly = screeningBody({ generatedAt: FIXED_GENERATED_AT });
  const ok = await fetchJson(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(bodyOnly)
  });
  assert.equal(ok.status, 201);
});

test('报告隔离：不同 clientId 互相看不到（404），列表互不可见', async (t) => {
  const { baseUrl } = await reportsApp(t);
  const created = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: FIXED_GENERATED_AT }));
  assert.equal(created.status, 201);
  const id = created.body.id;

  const own = await fetchJson(`${baseUrl}/api/reports/${id}`, { headers: clientHeaders(CLIENT_A) });
  assert.equal(own.status, 200);
  assert.equal(own.body.report.id, id);
  assert.equal(own.body.meta.id, id);
  assert.equal('clientHash' in own.body.meta, false);

  const other = await fetchJson(`${baseUrl}/api/reports/${id}`, { headers: clientHeaders(CLIENT_B) });
  assert.equal(other.status, 404);
  assert.equal(other.body.error.code, 'report_not_found');

  const otherList = await fetchJson(`${baseUrl}/api/reports`, { headers: clientHeaders(CLIENT_B) });
  assert.equal(otherList.status, 200);
  assert.equal(otherList.body.items.length, 0);
});

test('GET /api/reports：倒序、limit、total、summary 字段齐全', async (t) => {
  const { baseUrl } = await reportsApp(t);
  const first = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    generatedAt: '2026-01-01T00:00:00.000Z'
  }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await postJson(`${baseUrl}/api/reports`, '', screeningBody({
    generatedAt: '2026-01-02T00:00:00.000Z'
  }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  const third = await postJson(`${baseUrl}/api/reports`, '', journeyBody({
    generatedAt: '2026-01-03T00:00:00.000Z'
  }));

  const page = await fetchJson(`${baseUrl}/api/reports?limit=2`, { headers: clientHeaders(CLIENT_A) });
  assert.equal(page.status, 200);
  assert.equal(page.body.total, 3);
  assert.equal(page.body.items.length, 2);
  assert.equal(page.body.items[0].id, third.body.id);
  assert.equal(page.body.items[1].id, second.body.id);
  const summary = page.body.items[1];
  for (const key of ['id', 'kind', 'generatedAt', 'title', 'phq9', 'gad7', 'band', 'safety', 'adviceTier']) {
    assert.ok(key in summary, `summary 缺字段 ${key}`);
  }
  assert.equal(summary.phq9, 10);

  assert.equal((await fetchJson(`${baseUrl}/api/reports?limit=0`, { headers: clientHeaders(CLIENT_A) })).status, 400);
  assert.equal((await fetchJson(`${baseUrl}/api/reports?limit=abc`, { headers: clientHeaders(CLIENT_A) })).status, 400);
  assert.equal((await fetchJson(`${baseUrl}/api/reports`, { headers: clientHeaders(CLIENT_A) })).body.items.length, 3);
  assert.ok(first.body.id);
});

test('screening 趋势：既往报告进入 history（trend.n 递增）', async (t) => {
  const { baseUrl } = await reportsApp(t);
  const first = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-01T00:00:00.000Z' }));
  assert.equal(first.body.report.trend.n, 0);
  const second = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-02T00:00:00.000Z' }));
  assert.equal(second.body.report.trend.n, 1);
  const third = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: '2026-01-03T00:00:00.000Z' }));
  assert.equal(third.body.report.trend.n, 2);
});

test('generatedAt 非法 → 400;相同输入与 generatedAt 的两次报告内容一致（仅 id 不同）', async (t) => {
  const { baseUrl } = await reportsApp(t);
  const bad = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: 'not-a-date' }));
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'invalid_time');

  const one = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ generatedAt: FIXED_GENERATED_AT }));
  // 用另一个 client（无历史），保证 history 一致 → 报告应逐字节一致（仅 id 不同）
  const two = await postJson(
    `${baseUrl}/api/reports`,
    '',
    screeningBody({ clientId: CLIENT_B, generatedAt: FIXED_GENERATED_AT }),
    clientHeaders(CLIENT_B)
  );
  assert.equal(one.status, 201);
  assert.equal(two.status, 201);
  const strip = (report) => ({ ...report, id: null });
  assert.deepEqual(strip(one.body.report), strip(two.body.report));
});

test('错误方法 / 未知 kind / 非 JSON Content-Type / 深嵌套 → 400/405/415', async (t) => {
  const { baseUrl } = await reportsApp(t);
  assert.equal((await fetch(`${baseUrl}/api/reports`, { method: 'PUT' })).status, 405);
  const unknownKind = await postJson(`${baseUrl}/api/reports`, '', screeningBody({ kind: 'mbti' }));
  assert.equal(unknownKind.status, 400);
  assert.equal(unknownKind.body.error.code, 'invalid_kind');

  const wrongType = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', ...clientHeaders() },
    body: JSON.stringify(screeningBody())
  });
  assert.equal(wrongType.status, 415);

  const deep = screeningBody();
  deep.extra = { a: { b: { c: { d: { e: 1 } } } } };
  const nested = await postJson(`${baseUrl}/api/reports`, '', deep);
  assert.equal(nested.status, 400);
  assert.equal(nested.body.error.code, 'invalid_body');
});

test('GET /api/reports/:id 缺 X-Client-Id → 400；非法 id 段 → 404', async (t) => {
  const { baseUrl } = await reportsApp(t);
  assert.equal((await fetchJson(`${baseUrl}/api/reports/00000000-0000-4000-8000-000000000000`)).status, 400);
  const badId = await fetchJson(`${baseUrl}/api/reports/..%2f..%2fetc`, { headers: clientHeaders() });
  assert.equal(badId.status, 404);
  assert.equal(badId.body.error.code, 'report_not_found');
});