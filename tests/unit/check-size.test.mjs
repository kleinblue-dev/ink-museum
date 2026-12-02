// check-size.test.mjs — 行数门禁与 CI 归位（R-17）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PROJECT_ROOT } from '../../server/config.mjs';

function run(root, limit) {
  return spawnSync(process.execPath, ['scripts/check-size.mjs', '--root', root, '--limit', `js/a.js=${limit}`], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8'
  });
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'im-size-'));
  fs.mkdirSync(path.join(root, 'js'), { recursive: true });
  fs.writeFileSync(path.join(root, 'js/a.js'), '1\n2\n3\n4\n5\n');
  return root;
}

test('超出阈值 → 退出 1 且输出含「超出 1 行」；等于阈值 → 0', () => {
  const root = fixture();
  try {
    const over = run(root, 4);
    assert.equal(over.status, 1);
    assert.match(over.stderr + over.stdout, /js\/a\.js 5 超出 1 行/);
    const exact = run(root, 5);
    assert.equal(exact.status, 0);
    assert.match(exact.stdout, /check-size PASS/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('真实仓库运行 → 退出 0（当前基线）', () => {
  const result = spawnSync(process.execPath, ['scripts/check-size.mjs'], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('CI 配置含 node-version / docker build / lint-copy / check-size，且无跳过兜底', () => {
  const text = fs.readFileSync(path.join(PROJECT_ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(text, /node-version/);
  assert.match(text, /docker build/);
  assert.match(text, /lint-copy/);
  assert.match(text, /check-size/);
  assert.equal(text.includes('if [ -f scripts/lint-copy.mjs ]'), false);
  assert.equal(fs.existsSync(path.join(PROJECT_ROOT, 'deploy/github-actions-ci.yml')), false);
});
