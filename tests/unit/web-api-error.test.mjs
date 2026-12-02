// web-api-error.test.mjs — 请求 ID 与错误映射（R-15）
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../../content/content.js';
import { api, makeRequestId, mapHttpError, saveReportRemote } from '../../js/api.js';

test('makeRequestId：匹配服务端正则且两次不同', () => {
  const first = makeRequestId();
  const second = makeRequestId();
  assert.match(first, /^[A-Za-z0-9._:-]{8,128}$/);
  assert.match(second, /^[A-Za-z0-9._:-]{8,128}$/);
  assert.notEqual(first, second);
});

test('mapHttpError：429/503/断网/其他状态', () => {
  assert.equal(mapHttpError(429, null, 'rid1', 12), CONTENT.errors.rateLimited.replace('{sec}', '12'));
  assert.ok(mapHttpError(503, null, 'rid1', 0).includes('rid1'));
  assert.equal(mapHttpError(0, null), CONTENT.errors.network);
  assert.equal(mapHttpError(404, null, 'rid1'), null);
  assert.ok(mapHttpError(413, null).includes('内容'));
});

test('saveReportRemote：local 模式返回结构化错误而非 null', async () => {
  const savedWindow = globalThis.window;
  const savedFetch = globalThis.fetch;
  globalThis.window = { location: { search: '?api=local', protocol: 'https:', hostname: 'x.test' } };
  globalThis.fetch = async () => {
    throw new Error('local 模式不应发请求');
  };
  api.mode = 'local';
  api.checked = true;
  try {
    const result = await saveReportRemote({ kind: 'screening', payload: {}, consent: {} });
    assert.equal(result.id, null);
    assert.equal(result.stored, false);
    assert.equal(result.report, null);
    assert.equal(result.error.code, 'local-mode');
    assert.equal(result.error.status, 0);
  } finally {
    globalThis.window = savedWindow;
    globalThis.fetch = savedFetch;
    api.mode = 'local';
  }
});
