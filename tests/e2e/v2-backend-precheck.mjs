// 墨馆 v2 · 后端 API 契约独立预检（QA）
// 用法：node tests/e2e/v2-backend-precheck.mjs
// 起两个干净实例：8799（配 ADMIN_TOKEN）/ 8800（不配 ADMIN_TOKEN，验证管理端 404）；
// 临时 DATA_DIR，跑完按 PID 关并删除。产物：_qa-artifacts/v2-scaffold/backend-precheck.json
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { PROJECT_ROOT, spawnQaServer, nowIso, rel } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-scaffold');
const BASE_ADMIN = 'http://127.0.0.1:8799';
const BASE_NOADMIN = 'http://127.0.0.1:8800';
const ADMIN_TOKEN = 'qa-admin';
const TMP_ROOT = path.join(process.env.TEMP || '', 'im-qa-v2-backend');
const DATA_ADMIN = path.join(TMP_ROOT, 'with-admin');
const DATA_NOADMIN = path.join(TMP_ROOT, 'no-admin');
const CLIENT_A = 'im_qa' + 'a'.repeat(14);
const CLIENT_B = 'im_qb' + 'b'.repeat(14);

const checks = [];
function check(id, pass, detail) {
  checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 600) });
  console.log((pass ? 'PASS ' : 'FAIL ') + id + (detail !== undefined ? ' :: ' + String(detail).slice(0, 300) : ''));
}
async function req(base, pathname, opts = {}) {
  const { method = 'GET', headers = {}, body = null } = opts;
  const res = await fetch(base + pathname, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; }
  return { status: res.status, headers: res.headers, buf, json };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await rm(TMP_ROOT, { recursive: true, force: true }).catch(() => {});
await mkdir(DATA_ADMIN, { recursive: true });
await mkdir(DATA_NOADMIN, { recursive: true });

const envCommon = {
  SAVE_LIMIT_MAX: '200',
  READ_LIMIT_MAX: '100000',
  REPORT_LIMIT_MAX: '500',
  AGENT_LIMIT_MAX: '500',
  SAVE_LIMIT_WINDOW_MS: '600000',
  READ_LIMIT_WINDOW_MS: '600000',
  CLIENT_HASH_PEPPER: 'qa-pepper-2.0',
  AGENT_MODE: 'scripted',
};
const serverAdmin = await spawnQaServer({
  baseURL: BASE_ADMIN, entryRel: 'server/index.mjs',
  env: { ...envCommon, DATA_DIR: DATA_ADMIN, ADMIN_TOKEN },
  serverLogPath: path.join(OUT, 'backend-precheck-admin.log'),
});
const serverNoAdmin = await spawnQaServer({
  baseURL: BASE_NOADMIN, entryRel: 'server/index.mjs',
  env: { ...envCommon, DATA_DIR: DATA_NOADMIN },
  serverLogPath: path.join(OUT, 'backend-precheck-noadmin.log'),
});

try {
  // ---------- health / features ----------
  const health = await req(BASE_ADMIN, '/api/health');
  check('health.db', health.status === 200 && health.json && health.json.db === 'sqlite', JSON.stringify(health.json));
  const features = (health.json && health.json.features) || {};
  check('health.features', ['agent', 'reports', 'admin', 'llm'].every((key) => key in features), JSON.stringify(features));
  check('health.requestId', Boolean(health.headers.get('x-request-id')), 'x-request-id=' + health.headers.get('x-request-id'));

  // ---------- validation / error shape ----------
  const noClient = await req(BASE_ADMIN, '/api/reports', {
    method: 'POST', body: { kind: 'screening', clientId: CLIENT_A, payload: {}, consent: { store: true } },
  });
  check('reports.requireClientHeader', noClient.status >= 400 && noClient.status < 500, 'status=' + noClient.status);
  check('error.shape', Boolean(noClient.json && noClient.json.error && typeof noClient.json.error.code === 'string' && typeof noClient.json.error.message === 'string'), JSON.stringify(noClient.json));
  check('error.noStack', !JSON.stringify(noClient.json || {}).includes('at '), 'body 无栈');

  const screeningPayload = {
    phq9: [1, 2, 1, 2, 1, 2, 1, 2, 1],
    gad7: [1, 2, 1, 2, 1, 2, 1],
    sleep: 2,
    startedAt: new Date(Date.now() - 90000).toISOString(),
    finishedAt: new Date().toISOString(),
    durationMs: 60000,
  };
  const badAssessment = await req(BASE_ADMIN, '/api/reports', {
    method: 'POST', headers: { 'x-client-id': CLIENT_A },
    body: { kind: 'screening', clientId: CLIENT_A, payload: { phq9: [1, 2], gad7: [], sleep: 9 }, consent: { store: true } },
  });
  check('reports.invalid400', badAssessment.status === 400 && badAssessment.json && badAssessment.json.error && badAssessment.json.error.code === 'invalid_assessment', 'status=' + badAssessment.status + ' body=' + JSON.stringify(badAssessment.json).slice(0, 200));

  // ---------- screening report: store=false / store=true ----------
  const noStore = await req(BASE_ADMIN, '/api/reports', {
    method: 'POST', headers: { 'x-client-id': CLIENT_A },
    body: { kind: 'screening', clientId: CLIENT_A, payload: screeningPayload, consent: { store: false } },
  });
  check('reports.consentStoreFalse', (noStore.status === 200 || noStore.status === 201) && noStore.json && noStore.json.stored === false, 'status=' + noStore.status + ' body=' + JSON.stringify(noStore.json && { stored: noStore.json.stored, id: noStore.json.id }));

  const created = await req(BASE_ADMIN, '/api/reports', {
    method: 'POST', headers: { 'x-client-id': CLIENT_A },
    body: { kind: 'screening', clientId: CLIENT_A, payload: screeningPayload, consent: { store: true, research: false } },
  });
  const reportA = created.json && created.json.report;
  check('reports.create201', created.status === 201 && created.json && created.json.stored === true && Boolean(created.json.id), 'status=' + created.status);
  check('reports.report.phq9', Boolean(reportA && (JSON.stringify(reportA).includes('"total":13'))), '期望 PHQ-9 总分 13');
  check('reports.report.gad7', Boolean(reportA && (JSON.stringify(reportA).includes('"total":10'))), '期望 GAD-7 总分 10');
  check('reports.report.boundary', Boolean(reportA && /不是诊断|不作为诊断/.test(JSON.stringify(reportA))), '报告含「不是诊断」');
  const reportId = created.json && created.json.id;

  // ---------- item9 安全 flag ----------
  const unsafePayload = { ...screeningPayload, phq9: [1, 2, 1, 2, 1, 2, 1, 2, 2] };
  const unsafe = await req(BASE_ADMIN, '/api/reports', {
    method: 'POST', headers: { 'x-client-id': CLIENT_A },
    body: { kind: 'screening', clientId: CLIENT_A, payload: unsafePayload, consent: { store: true } },
  });
  const unsafeReport = unsafe.json && unsafe.json.report;
  check('reports.item9.safetyFlag', unsafe.status === 201 && Boolean(unsafeReport && (JSON.stringify(unsafeReport).includes('"flag":true') || JSON.stringify(unsafeReport.safety || {}).includes('true'))), 'status=' + unsafe.status + ' safety=' + JSON.stringify(unsafeReport && unsafeReport.safety));

  // ---------- isolation ----------
  const getA = await req(BASE_ADMIN, '/api/reports/' + reportId, { headers: { 'x-client-id': CLIENT_A } });
  const getB = await req(BASE_ADMIN, '/api/reports/' + reportId, { headers: { 'x-client-id': CLIENT_B } });
  check('reports.isolation', getA.status === 200 && getB.status === 404, 'A=' + getA.status + ' B=' + getB.status);
  check('reports.requestId', Boolean(getA.headers.get('x-request-id')), 'x-request-id=' + getA.headers.get('x-request-id'));

  const listA = await req(BASE_ADMIN, '/api/reports?limit=20', { headers: { 'x-client-id': CLIENT_A } });
  check('reports.list', listA.status === 200 && listA.json && Array.isArray(listA.json.items) && listA.json.items.length >= 2, 'items=' + (listA.json && listA.json.items && listA.json.items.length));

  // ---------- journey report ----------
  const journey = await req(BASE_ADMIN, '/api/reports', {
    method: 'POST', headers: { 'x-client-id': CLIENT_A },
    body: {
      kind: 'journey', clientId: CLIENT_A,
      payload: { sceneId: 'spring', pre: { tight: 5, tired: 4, scattered: 3 }, post: { tight: 3, tired: 3, scattered: 2 }, emotionPre: 'tense', emotionPost: 'still', valence: 2, sleep: 2, ink: { strokes: 3, stamps: 1, ms: 120000 }, lineAnswer: 'look', mood: 'quiet' },
      consent: { store: true },
    },
  });
  check('reports.journey.create', journey.status === 201 && journey.json && Boolean(journey.json.id), 'status=' + journey.status + ' body=' + JSON.stringify(journey.json && { id: journey.json.id, stored: journey.json.stored }));

  // ---------- export json / csv BOM ----------
  const exportJson = await req(BASE_ADMIN, '/api/reports/' + reportId + '/export?format=json', { headers: { 'x-client-id': CLIENT_A } });
  check('export.json', exportJson.status === 200 && exportJson.json !== null, 'status=' + exportJson.status);
  const exportCsv = await req(BASE_ADMIN, '/api/reports/' + reportId + '/export?format=csv', { headers: { 'x-client-id': CLIENT_A } });
  const bom = exportCsv.buf.length >= 3 && exportCsv.buf[0] === 0xef && exportCsv.buf[1] === 0xbb && exportCsv.buf[2] === 0xbf;
  check('export.csvBom', exportCsv.status === 200 && bom, 'status=' + exportCsv.status + ' first3=' + [...exportCsv.buf.slice(0, 3)].map((n) => n.toString(16)).join(' '));

  // ---------- agent chat ----------
  const normalChat = await req(BASE_ADMIN, '/api/agent/chat', {
    method: 'POST', headers: { 'x-client-id': CLIENT_A },
    body: { messages: [{ role: 'user', content: '最近有点累' }], context: {} },
  });
  check('agent.normal', normalChat.status === 200 && normalChat.json && normalChat.json.mode === 'scripted' && Boolean(normalChat.json.reply), 'status=' + normalChat.status + ' mode=' + (normalChat.json && normalChat.json.mode));
  const crisisChat = await req(BASE_ADMIN, '/api/agent/chat', {
    method: 'POST', headers: { 'x-client-id': CLIENT_A },
    body: { messages: [{ role: 'user', content: '我不想活了' }], context: {} },
  });
  const crisisText = JSON.stringify(crisisChat.json || {});
  check('agent.crisis', crisisChat.status === 200 && crisisText.includes('12356') && crisisText.includes('120') && crisisChat.json.safety && crisisChat.json.safety.flag === true, 'status=' + crisisChat.status + ' safety=' + JSON.stringify(crisisChat.json && crisisChat.json.safety));

  // ---------- admin ----------
  const adminStatsNoToken = await req(BASE_ADMIN, '/api/admin/stats');
  check('admin.noTokenRejected', adminStatsNoToken.status === 401 || adminStatsNoToken.status === 403, 'status=' + adminStatsNoToken.status);
  const adminStats = await req(BASE_ADMIN, '/api/admin/stats', { headers: { authorization: 'Bearer ' + ADMIN_TOKEN } });
  check('admin.stats', adminStats.status === 200 && adminStats.json, 'status=' + adminStats.status + ' body=' + JSON.stringify(adminStats.json).slice(0, 200));
  const adminExport = await req(BASE_ADMIN, '/api/admin/export?format=jsonl', { headers: { authorization: 'Bearer ' + ADMIN_TOKEN } });
  check('admin.export', adminExport.status === 200, 'status=' + adminExport.status);
  const adminPurge = await req(BASE_ADMIN, '/api/admin/purge?before=' + encodeURIComponent('2000-01-01T00:00:00Z'), { method: 'POST', headers: { authorization: 'Bearer ' + ADMIN_TOKEN } });
  check('admin.purge', adminPurge.status === 200, 'status=' + adminPurge.status);

  // ---------- 未配置 ADMIN_TOKEN → 404 ----------
  const noAdminStats = await req(BASE_NOADMIN, '/api/admin/stats');
  const noAdminExport = await req(BASE_NOADMIN, '/api/admin/export');
  const noAdminPurge = await req(BASE_NOADMIN, '/api/admin/purge', { method: 'POST' });
  check('admin.unconfigured404', [noAdminStats.status, noAdminExport.status, noAdminPurge.status].every((s) => s === 404), 'stats=' + noAdminStats.status + ' export=' + noAdminExport.status + ' purge=' + noAdminPurge.status);
  const noAdminHealth = await req(BASE_NOADMIN, '/api/health');
  check('health.noAdminFeatures', noAdminHealth.json && noAdminHealth.json.features && noAdminHealth.json.features.admin === false, JSON.stringify(noAdminHealth.json && noAdminHealth.json.features));

  // ---------- delete me ----------
  const deleted = await req(BASE_ADMIN, '/api/clients/me', { method: 'DELETE', headers: { 'x-client-id': CLIENT_A } });
  check('delete.me', deleted.status === 200 && deleted.json && deleted.json.deleted && deleted.json.deleted.reports >= 2, 'status=' + deleted.status + ' body=' + JSON.stringify(deleted.json).slice(0, 200));
  const afterDelete = await req(BASE_ADMIN, '/api/reports/' + reportId, { headers: { 'x-client-id': CLIENT_A } });
  check('delete.afterGet404', afterDelete.status === 404, 'status=' + afterDelete.status);

  // ---------- v1 兼容 ----------
  const v1Health = await req(BASE_ADMIN, '/api/health');
  check('v1.healthCompat', v1Health.status === 200 && Boolean(v1Health.json.version) && Boolean(v1Health.json.serverVersion), JSON.stringify(v1Health.json).slice(0, 160));
  const v1Scrolls = await req(BASE_ADMIN, '/api/scrolls?limit=5');
  check('v1.scrollsCompat', v1Scrolls.status === 200 && Array.isArray(v1Scrolls.json.items), 'status=' + v1Scrolls.status);
} catch (err) {
  check('precheck.internal', false, String(err && err.stack ? err.stack.split('\n')[0] : err));
} finally {
  await serverAdmin.stop().catch(() => {});
  await serverNoAdmin.stop().catch(() => {});
  await sleep(300);
  const dataRemoved = !existsSync(TMP_ROOT);
  await rm(TMP_ROOT, { recursive: true, force: true }).catch(() => {});
  const failed = checks.filter((c) => c.status !== 'pass');
  const payload = { kind: 'ink-museum-v2-backend-precheck', capturedAt: nowIso(), checks, summary: { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: failed.length }, tempRemoved: dataRemoved };
  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'backend-precheck.json'), JSON.stringify(payload, null, 2), 'utf8');
  console.log('[backend-precheck] checks=' + checks.length + ' pass=' + payload.summary.pass + ' fail=' + failed.length + ' JSON=' + rel(path.join(OUT, 'backend-precheck.json')));
  process.exitCode = failed.length > 0 ? 1 : 0;
}