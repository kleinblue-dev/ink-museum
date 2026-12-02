// 墨馆后端 v2.1 · 静态资源白名单测试（R-14 安全加固）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  RELAXED_LIMITS,
  startAppOnly,
  makePublicFixture,
  makeTempDir,
  removeDir,
  fetchJson
} from './helpers.mjs';
import { isPublicPath, PUBLIC_EXACT, PUBLIC_PREFIXES } from '../static.mjs';

async function seedDenied(publicDir) {
  const files = {
    'admin.html': '<!doctype html><title>管理测试</title>\n',
    'css/a.css': ':root { color: #000; }\n',
    'js/a.js': 'export const a = 1;\n',
    'js/admin/main.js': 'export const x = 1;\n',
    'content/a.js': 'export const y = 2;\n',
    'assets/a.webp': 'RIFF0000WEBP',
    'server/data/museum.db': 'SQLite format 3\0fake-db',
    'server/config.mjs': 'export const secret = 1;\n',
    'docs/x.md': '# 内部文档\n',
    'tests/x.mjs': 'export const t = 1;\n',
    'scripts/x.mjs': 'export const s = 1;\n',
    'deploy/Dockerfile': 'FROM node:24-slim\n',
    'package.json': '{"name":"private"}\n',
    '.env': 'CLIENT_HASH_PEPPER=secret\n',
    '.git/config': '[remote "origin"]\n',
    '_qa-artifacts/x.log': 'qa artifact\n'
  };
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(publicDir, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

async function setup(t) {
  const dataDir = await makeTempDir('ink-museum-allow-data-');
  const fixture = await makePublicFixture();
  await seedDenied(fixture.publicDir);
  const ctx = await startAppOnly({ dataDir, publicDir: fixture.publicDir, env: {}, limits: RELAXED_LIMITS });
  t.after(async () => {
    await ctx.cleanup();
    await removeDir(dataDir);
    await removeDir(fixture.root);
  });
  return ctx;
}

test('isPublicPath：白名单常量与允许/拒绝矩阵', () => {
  assert.ok(PUBLIC_EXACT.has('/index.html'));
  assert.ok(PUBLIC_PREFIXES.includes('/assets/'));
  for (const allowed of [
    '/index.html', '/admin.html', '/manifest.webmanifest', '/robots.txt', '/.nojekyll', '/README.md',
    '/css/a.css', '/js/a.js', '/js/admin/main.js', '/content/a.js', '/assets/a.webp', '/data/masks.json',
    '/nested/deep/index.html'
  ]) {
    assert.equal(isPublicPath(allowed), true, allowed);
  }
  for (const denied of [
    '/server/data/museum.db', '/server/config.mjs', '/docs/x.md', '/tests/x.mjs', '/scripts/x.mjs',
    '/deploy/Dockerfile', '/package.json', '/.env', '/.git/config', '/_qa-artifacts/x.log',
    '/css/../server/config.mjs', '/css\\..\\server', '/', 'css/a.css', '/css/a.css\0'
  ]) {
    assert.equal(isPublicPath(denied), false, denied);
  }
});

test('允许项全部 200：入口 / 静态目录 / 管理后台资源', async (t) => {
  const { baseUrl } = await setup(t);
  const allowed = [
    '/', '/index.html', '/admin', '/admin.html',
    '/css/a.css', '/js/a.js', '/js/admin/main.js', '/content/a.js',
    '/assets/a.webp', '/data/masks.json', '/manifest.webmanifest', '/robots.txt'
  ];
  for (const pathname of allowed) {
    const response = await fetch(`${baseUrl}${pathname}`);
    assert.equal(response.status, 200, pathname);
    await response.arrayBuffer();
  }
});

test('拒绝项全部 404：数据库 / 源码 / 文档 / 测试 / 脚本 / 配置 / 隐藏文件', async (t) => {
  const { baseUrl } = await setup(t);
  const denied = [
    '/server/data/museum.db', '/server/config.mjs', '/docs/x.md', '/tests/x.mjs', '/scripts/x.mjs',
    '/deploy/Dockerfile', '/package.json', '/.env', '/.git/config', '/_qa-artifacts/x.log'
  ];
  for (const pathname of denied) {
    const result = await fetchJson(`${baseUrl}${pathname}`);
    assert.equal(result.status, 404, pathname);
    assert.equal(result.text.includes('SQLite format 3'), false, pathname);
    assert.equal(result.text.includes('CLIENT_HASH_PEPPER'), false, pathname);
  }
});

test('穿越路径（含编码 ..）非 200，且不泄漏 server/config.mjs', async (t) => {
  const { baseUrl } = await setup(t);
  for (const pathname of [
    '/css/..%2f..%2fserver%2fconfig.mjs',
    '/%2e%2e%2fserver%2fconfig.mjs',
    '/css/%2e%2e/%2e%2e/package.json'
  ]) {
    const result = await fetchJson(`${baseUrl}${pathname}`);
    assert.ok([403, 404].includes(result.status), `${pathname} status=${result.status}`);
    assert.equal(result.text.includes('secret'), false, pathname);
  }
});

test('HEAD 允许项：200 且无 body', async (t) => {
  const { baseUrl } = await setup(t);
  const response = await fetch(`${baseUrl}/css/a.css`, { method: 'HEAD' });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '');
});

test('数据库与 WAL 不可匿名下载', async (t) => {
  const { baseUrl } = await setup(t);
  for (const pathname of ['/server/data/museum.db', '/server/data/museum.db-wal']) {
    const result = await fetchJson(`${baseUrl}${pathname}`);
    assert.equal(result.status, 404, pathname);
  }
});

test('文档与 PRD 不可匿名下载', async (t) => {
  const { baseUrl } = await setup(t);
  for (const pathname of ['/docs/x.md', '/docs/PRD_V2.1.md']) {
    assert.equal((await fetchJson(`${baseUrl}${pathname}`)).status, 404, pathname);
  }
});

test('package.json 与 .env 不可匿名下载', async (t) => {
  const { baseUrl } = await setup(t);
  for (const pathname of ['/package.json', '/.env']) {
    const result = await fetchJson(`${baseUrl}${pathname}`);
    assert.equal(result.status, 404, pathname);
    assert.equal(result.text.includes('CLIENT_HASH_PEPPER'), false, pathname);
  }
});

test('测试 / 脚本 / 部署目录不可匿名下载', async (t) => {
  const { baseUrl } = await setup(t);
  for (const pathname of ['/tests/x.mjs', '/scripts/x.mjs', '/deploy/Dockerfile']) {
    assert.equal((await fetchJson(`${baseUrl}${pathname}`)).status, 404, pathname);
  }
});

test('管理后台静态资源仍可访问（/admin 与 /js/admin/main.js）', async (t) => {
  const { baseUrl } = await setup(t);
  assert.equal((await fetch(`${baseUrl}/admin`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/js/admin/main.js`)).status, 200);
  await (await fetch(`${baseUrl}/admin`)).text();
});
