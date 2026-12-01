// 墨馆后端 · 存储测试（v1 JSONL→SQLite 迁移 / 图片原子写 / 幂等跨重启）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  CONTENT,
  RELAXED_LIMITS,
  startAppOnly,
  saveScroll,
  samplePayload,
  fetchJson,
  makeTempDir,
  makePublicFixture,
  removeDir,
  appendRaw,
  readLegacyRaw,
  readDbBytes,
  readMeta,
  makeLegacyRecord
} from './helpers.mjs';

function appOptions(dataDir, publicDir) {
  return { env: {}, dataDir, publicDir, limits: RELAXED_LIMITS };
}

test('v1 JSONL 启动迁移：导入记录、坏行跳过并计数、原文件保留、重启不重复导入', async () => {
  const dataDir = await makeTempDir('ink-museum-store-');
  const fixture = await makePublicFixture();
  const options = appOptions(dataDir, fixture.publicDir);
  const first = makeLegacyRecord({ id: '11111111-1111-4111-8111-111111111111' });
  const second = makeLegacyRecord({ id: '22222222-2222-4222-8222-222222222222' });
  const legacyText = [JSON.stringify(first), JSON.stringify(second), 'not-json', '{"id":"broken"}', '{"torn":'].join('\n') + '\n';
  await appendRaw(dataDir, legacyText);
  const before = await readLegacyRaw(dataDir);
  let active = null;
  try {
    active = await startAppOnly(options);
    const stats = await fetchJson(`${active.baseUrl}/api/stats`);
    assert.equal(stats.status, 200);
    assert.equal(stats.body.total, 2);
    assert.equal(stats.body.badLines, 3);

    const list = await fetchJson(`${active.baseUrl}/api/scrolls`);
    assert.deepEqual(new Set(list.body.items.map((item) => item.id)), new Set([first.id, second.id]));

    // 原 JSONL 原样保留
    assert.equal(await readLegacyRaw(dataDir), before);

    // 数据库不出现原始 clientId（含 WAL）
    const raw = await readDbBytes(dataDir);
    assert.equal(raw.includes('im_legacyclient01'), false, 'SQLite 不得存原始 clientId');

    // 迁移后可继续保存新画卷
    const third = await saveScroll(active.baseUrl);
    assert.ok(third.id);
    await active.cleanup();
    active = null;

    // 重启：不重复导入
    const again = await startAppOnly({ ...options, publicDir: fixture.publicDir });
    try {
      const stats2 = await fetchJson(`${again.baseUrl}/api/stats`);
      assert.equal(stats2.body.total, 3);
      assert.equal(stats2.body.badLines, 3);
      const meta = await readMeta(dataDir);
      assert.equal(meta.migration_done, '1');
      assert.equal(meta.migrated_scrolls, '2');
      assert.equal(meta.migration_bad_lines, '3');
    } finally {
      await again.cleanup();
    }
  } finally {
    if (active) await active.cleanup().catch(() => {});
    await removeDir(dataDir);
    await removeDir(fixture.root);
  }
});

test('图片原子写入：images/ 下只有 <id>.<webp|png>，无临时文件残留', async () => {
  const dataDir = await makeTempDir('ink-museum-store-');
  const fixture = await makePublicFixture();
  const active = await startAppOnly(appOptions(dataDir, fixture.publicDir));
  try {
    const webpScroll = await saveScroll(active.baseUrl);
    const pngScroll = await saveScroll(active.baseUrl, { image: samplePayload().image });
    const pngPayload = { image: samplePayload().image };
    const pngScroll2 = await saveScroll(active.baseUrl);
    void pngPayload;
    const files = await readdir(path.join(dataDir, 'images'));
    assert.equal(files.length, 3);
    for (const file of files) {
      assert.match(file, /^[0-9a-f-]{36}\.(webp|png)$/);
      assert.equal(file.includes('.tmp'), false);
    }
    assert.ok(webpScroll.id && pngScroll.id && pngScroll2.id);
    assert.ok(files.includes(`${webpScroll.id}.webp`));
  } finally {
    await active.cleanup().catch(() => {});
    await removeDir(dataDir);
    await removeDir(fixture.root);
  }
});

test('幂等键跨重启仍生效：重放返回同 id，不重复落盘', async () => {
  const dataDir = await makeTempDir('ink-museum-store-');
  const fixture = await makePublicFixture();
  const options = appOptions(dataDir, fixture.publicDir);
  const key = 'restart-idem-key-1';
  const payload = samplePayload();
  const headers = { 'content-type': 'application/json', 'idempotency-key': key };
  let active = await startAppOnly(options);
  try {
    const first = await fetchJson(`${active.baseUrl}/api/scrolls`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    assert.equal(first.status, 201);
    await active.cleanup();

    active = await startAppOnly({ ...options, publicDir: fixture.publicDir });
    const replay = await fetchJson(`${active.baseUrl}/api/scrolls`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.headers.get('idempotent-replay'), 'true');
    assert.equal(replay.body.id, first.body.id);
    const list = await fetchJson(`${active.baseUrl}/api/scrolls`);
    assert.equal(list.body.total, 1);
  } finally {
    await active.cleanup().catch(() => {});
    await removeDir(dataDir);
    await removeDir(fixture.root);
  }
});