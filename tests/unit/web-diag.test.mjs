// web-diag.test.mjs — 诊断环形缓冲与全局兜底（R-15）
import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAG_KEY, DIAG_MAX, diagnosticsText, installDiagnostics, readDiagnostics, recordDiag, summarizeUa } from '../../js/diag.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key)
  };
}

test('环形缓冲上限 20：写入 25 条后只剩 20 条', () => {
  const storage = memoryStorage();
  for (let i = 0; i < 25; i += 1) recordDiag({ type: 'error', message: 'e' + i, t: i }, storage);
  const items = readDiagnostics(storage);
  assert.equal(items.length, DIAG_MAX);
  assert.equal(items[0].message, 'e24');
  assert.equal(items[19].message, 'e5');
  assert.ok(storage.getItem(DIAG_KEY));
});

test('字段白名单：不含 note/messages/payload 原文', () => {
  const storage = memoryStorage();
  recordDiag({
    type: 'error',
    message: 'boom',
    note: '私密备注',
    messages: [{ role: 'user', content: '对话原文' }],
    payload: { token: 'secret' },
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'
  }, storage);
  const text = JSON.stringify(readDiagnostics(storage));
  assert.equal(text.includes('私密备注'), false);
  assert.equal(text.includes('对话原文'), false);
  assert.equal(text.includes('secret'), false);
  assert.equal(readDiagnostics(storage)[0].ua.os, 'ios');
  const bundled = JSON.parse(diagnosticsText(storage, { version: 'v2.1.1' }));
  assert.equal(bundled.app, 'ink-museum');
  assert.equal(bundled.version, 'v2.1.1');
});

test('summarizeUa：iPhone Safari / Android Chrome / Windows Firefox / 空串', () => {
  assert.deepEqual(summarizeUa('Mozilla/5.0 (iPhone) Version/17.0 Safari/605.1'), { os: 'ios', browser: 'safari' });
  assert.deepEqual(summarizeUa('Mozilla/5.0 (Linux; Android 14) Chrome/120.0'), { os: 'android', browser: 'chrome' });
  assert.deepEqual(summarizeUa('Mozilla/5.0 (Windows NT 10.0) Firefox/121.0'), { os: 'win', browser: 'firefox' });
  assert.deepEqual(summarizeUa(''), { os: 'linux*', browser: '' });
});

test('installDiagnostics：记录错误与拒绝，不调用 preventDefault 与 console.error', () => {
  const savedWindow = globalThis.window;
  const savedError = console.error;
  const listeners = {};
  const errors = [];
  globalThis.window = {
    addEventListener: (name, fn) => {
      listeners[name] = fn;
    },
    removeEventListener: () => {}
  };
  console.error = (...args) => errors.push(args.join(' '));
  let clock = 1000;
  const storage = memoryStorage();
  try {
    const uninstall = installDiagnostics({ storage, version: 'v2.1.1', getStep: () => 'ink', userAgent: 'Windows Firefox', now: () => clock });
    let prevented = false;
    listeners.error({ message: 'unhandled boom', preventDefault: () => { prevented = true; } });
    clock += 100;
    listeners.unhandledrejection({ reason: new Error('rejected boom'), preventDefault: () => { prevented = true; } });
    assert.equal(prevented, false);
    assert.equal(errors.length, 0);
    assert.equal(readDiagnostics(storage).length, 2);
    assert.equal(readDiagnostics(storage)[0].type, 'rejection');
    uninstall();
  } finally {
    globalThis.window = savedWindow;
    console.error = savedError;
  }
});
