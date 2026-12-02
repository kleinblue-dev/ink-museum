// 墨馆后端 v2.1 · 静态缓存 ETag / 304 / Cache-Control 分级 / CSP report-uri
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  RELAXED_LIMITS,
  startAppOnly,
  makePublicFixture,
  removeDir,
  fetchJson,
  makeTempDir
} from './helpers.mjs';
import { CSP_POLICY } from '../security.mjs';

async function startWithFixture(t) {
  const dataDir = await makeTempDir('ink-museum-cache-data-');
  const fixture = await makePublicFixture();
  const ctx = await startAppOnly({ dataDir, publicDir: fixture.publicDir, env: {}, limits: RELAXED_LIMITS });
  if (t) {
    t.after(async () => {
      await ctx.cleanup();
      await removeDir(dataDir);
      await removeDir(fixture.root);
    });
  }
  return { ...ctx, fixture };
}

test('GET /js/app.js：200 + ETag W/"<size>-<mtime>" + Last-Modified + 分级 Cache-Control', async (t) => {
  const { baseUrl } = await startWithFixture(t);
  const response = await fetch(`${baseUrl}/js/app.js`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('etag'), /^W\/"\d+-\d+"$/);
  assert.ok(response.headers.get('last-modified'));
  assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
});

test('If-None-Match 命中 → 304 无 body，仍带 ETag / Cache-Control', async (t) => {
  const { baseUrl } = await startWithFixture(t);
  const first = await fetch(`${baseUrl}/js/app.js`);
  const etag = first.headers.get('etag');
  await first.text();
  const second = await fetch(`${baseUrl}/js/app.js`, { headers: { 'if-none-match': etag } });
  assert.equal(second.status, 304);
  assert.equal(await second.text(), '');
  assert.equal(second.headers.get('etag'), etag);
  assert.match(second.headers.get('cache-control'), /max-age=0/);
  const wildcard = await fetch(`${baseUrl}/js/app.js`, { headers: { 'if-none-match': '*' } });
  assert.equal(wildcard.status, 304);
});

test('If-Modified-Since：等于 Last-Modified → 304；早一天 → 200', async (t) => {
  const { baseUrl } = await startWithFixture(t);
  const first = await fetch(`${baseUrl}/data/masks.json`);
  const lastModified = first.headers.get('last-modified');
  await first.text();
  const same = await fetch(`${baseUrl}/data/masks.json`, { headers: { 'if-modified-since': lastModified } });
  assert.equal(same.status, 304);
  const early = new Date(Date.parse(lastModified) - 24 * 60 * 60 * 1000).toUTCString();
  const older = await fetch(`${baseUrl}/data/masks.json`, { headers: { 'if-modified-since': early } });
  assert.equal(older.status, 200);
  await older.text();
});

test('HTML：/ 与 /nested/deep/ 均为 no-cache', async (t) => {
  const { baseUrl } = await startWithFixture(t);
  for (const pathname of ['/', '/nested/deep/']) {
    const response = await fetch(`${baseUrl}${pathname}`);
    assert.equal(response.headers.get('cache-control'), 'no-cache', pathname);
    await response.text();
  }
});

test('文件被修改后旧 ETag 失效 → 200 且 ETag 不同', async (t) => {
  const { baseUrl, fixture } = await startWithFixture(t);
  const first = await fetch(`${baseUrl}/css/app.css`);
  const etag = first.headers.get('etag');
  await first.text();
  await writeFile(path.join(fixture.publicDir, 'css/app.css'), ':root { color: #123456; }\n/* changed */\n');
  const second = await fetch(`${baseUrl}/css/app.css`, { headers: { 'if-none-match': etag } });
  assert.equal(second.status, 200);
  assert.notEqual(second.headers.get('etag'), etag);
  await second.text();
});

test('CSP_REPORT_URI：非空追加 report-uri，未设置时严格等于 CSP_POLICY', async (t) => {
  const withUri = await startWithFixture(t);
  const first = await fetchJson(`${withUri.baseUrl}/api/health`);
  assert.equal(first.headers.get('content-security-policy'), CSP_POLICY);

  const dataDir = await makeTempDir('ink-museum-cache-csp-');
  const fixture = await makePublicFixture();
  const ctx = await startAppOnly({
    dataDir,
    publicDir: fixture.publicDir,
    env: { CSP_REPORT_URI: 'https://x.test/csp' },
    limits: RELAXED_LIMITS
  });
  t.after(async () => {
    await ctx.cleanup();
    await removeDir(dataDir);
    await removeDir(fixture.root);
  });
  const result = await fetchJson(`${ctx.baseUrl}/api/health`);
  assert.equal(result.headers.get('content-security-policy'), `${CSP_POLICY}; report-uri https://x.test/csp`);
});
