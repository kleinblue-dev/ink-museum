// web-data-export.test.mjs — 本机导出包与计数文案（R-06）
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTENT } from '../../content/content.js';
import { buildLocalExportBundle, exportFilename, formatCounts } from '../../js/data-export.js';

test('buildLocalExportBundle：结构完整，画卷保留 dataURL 图片', () => {
  const now = Date.parse('2026-12-02T10:00:00.000Z');
  const bundle = buildLocalExportBundle({
    reports: [{ id: 'r1', kind: 'screening' }],
    scrolls: [{ id: 's1', image: 'data:image/webp;base64,AAAA' }],
    now,
    appVersion: 'v2.1.1',
    contentVersion: '2.0.0'
  });
  assert.equal(bundle.exportedAt, '2026-12-02T10:00:00.000Z');
  assert.equal(bundle.schemaVersion, '2.1.1');
  assert.equal(bundle.app, 'ink-museum');
  assert.equal(bundle.version, 'v2.1.1');
  assert.equal(bundle.contentVersion, '2.0.0');
  assert.equal(bundle.reports.length, 1);
  assert.equal(bundle.scrolls[0].image, 'data:image/webp;base64,AAAA');
  assert.deepEqual(bundle.safetyEvents, []);
});

test('导出包不含 agent / messages / 对话字段', () => {
  const bundle = buildLocalExportBundle({ reports: [{ id: 'r1' }], scrolls: [{ id: 's1' }] });
  const text = JSON.stringify(bundle);
  for (const key of ['agent', 'messages', 'conversation', 'AGENT_KEY']) assert.equal(text.includes(key), false, key);
});

test('formatCounts：按 content 模板生成计数行；安全事件为 0 时省略', () => {
  const template = CONTENT.settings.cloudCountsLine;
  assert.equal(formatCounts(template, { reports: 2, scrolls: 1, safetyEvents: 1 }), '报告 2 份 · 画卷 1 幅 · 安全事件 1 条');
  assert.equal(formatCounts(template, { reports: 2, scrolls: 1, safetyEvents: 0 }), '报告 2 份 · 画卷 1 幅');
});

test('exportFilename：前缀 + YYYY-MM-DD + .json', () => {
  const date = new Date('2026-12-02T10:00:00.000Z');
  assert.equal(exportFilename('ink-museum-my-data', date), 'ink-museum-my-data-2026-12-02.json');
  assert.match(exportFilename('x'), /^x-\d{4}-\d{2}-\d{2}\.json$/);
});
