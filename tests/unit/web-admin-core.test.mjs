// web-admin-core.test.mjs — 管理后台接口解析与权限矩阵
import test from 'node:test';
import assert from 'node:assert/strict';
import { adminFetch, canPurge, shouldShowExport } from '../../js/admin/api.js';

test('adminFetch：解析 X-Admin-Role / X-Request-Id 与数据', async () => {
  const savedFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => (name === 'x-admin-role' ? 'viewer' : name === 'x-request-id' ? 'rid-server-1' : null) },
      text: async () => JSON.stringify({ ok: true, reports: 2 })
    };
  };
  try {
    const result = await adminFetch('/api/admin/stats', { token: 'viewer-token' });
    assert.equal(result.ok, true);
    assert.equal(result.role, 'viewer');
    assert.equal(result.rid, 'rid-server-1');
    assert.equal(result.data.reports, 2);
    assert.equal(result.error, null);
    assert.equal(seen[0].init.headers.Authorization, 'Bearer viewer-token');
    assert.match(seen[0].init.headers['X-Request-Id'], /^im-[0-9a-f]{8}-/);
  } finally {
    globalThis.fetch = savedFetch;
  }
});

test('adminFetch：错误响应给出安全文案与 rid', async () => {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 500,
    headers: { get: (name) => (name === 'x-request-id' ? 'rid-500' : null) },
    text: async () => JSON.stringify({ error: { code: 'internal_error', message: '服务器内部错误' } })
  });
  try {
    const result = await adminFetch('/api/admin/audit', { token: 'x' });
    assert.equal(result.ok, false);
    assert.equal(result.status, 500);
    assert.match(result.error, /rid-500/);
    assert.equal(result.role, null);
  } finally {
    globalThis.fetch = savedFetch;
  }
});

test('shouldShowExport / canPurge：角色与表单矩阵', () => {
  assert.equal(shouldShowExport('admin'), true);
  assert.equal(shouldShowExport('viewer'), false);
  assert.equal(shouldShowExport(''), false);
  const valid = { role: 'admin', date: '2000-01-01T00:00:00.000Z', checked: true };
  assert.equal(canPurge(valid), true);
  assert.equal(canPurge({ ...valid, role: 'viewer' }), false);
  assert.equal(canPurge({ ...valid, checked: false }), false);
  assert.equal(canPurge({ ...valid, date: '' }), false);
  assert.equal(canPurge({ ...valid, date: 'not-a-date' }), false);
});
