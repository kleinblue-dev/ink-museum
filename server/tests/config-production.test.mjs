// 墨馆后端 v2.1 · 生产配置 fail-fast 测试
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertProductionConfig, resolveConfig, ConfigError } from '../config.mjs';
import { makeTempDir, removeDir, startProductionCli } from './helpers.mjs';

const PEPPER = 'a'.repeat(64);
const LONG_TOKEN = 'b'.repeat(40);

function check(env) {
  return assertProductionConfig(resolveConfig({ env: { NODE_ENV: 'production', ...env } }));
}

test('production 未配 pepper → error client_hash_pepper_dev', () => {
  const result = check({});
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((item) => item.code === 'client_hash_pepper_dev'));
  assert.ok(result.errors.find((item) => item.code === 'client_hash_pepper_dev').message.includes('CLIENT_HASH_PEPPER'));
});

test('production + pepper + RATE_LIMIT=off → error rate_limit_off', () => {
  const result = check({ CLIENT_HASH_PEPPER: PEPPER, RATE_LIMIT: 'off' });
  assert.ok(result.errors.some((item) => item.code === 'rate_limit_off'));
});

test('production + ADMIN_TOKEN 31 字符 → error admin_token_short', () => {
  const token = 'c'.repeat(31);
  const result = check({ CLIENT_HASH_PEPPER: PEPPER, ADMIN_TOKEN: token });
  assert.ok(result.errors.some((item) => item.code === 'admin_token_short'));
});

test('production + 两令牌相同 → error admin_tokens_identical；仅 viewer 时 admin_token_missing', () => {
  const result = check({ CLIENT_HASH_PEPPER: PEPPER, ADMIN_TOKEN: LONG_TOKEN, ADMIN_VIEWER_TOKEN: LONG_TOKEN });
  assert.ok(result.errors.some((item) => item.code === 'admin_tokens_identical'));
  const viewerOnly = check({ CLIENT_HASH_PEPPER: PEPPER, ADMIN_VIEWER_TOKEN: LONG_TOKEN });
  assert.ok(viewerOnly.warnings.some((item) => item.code === 'admin_token_missing'));
  assert.ok(viewerOnly.warnings.some((item) => item.code === 'admin_write_missing'));
});

test('非 production 使用 dev pepper → ok:true 且仅警告', () => {
  const result = assertProductionConfig(resolveConfig({ env: { NODE_ENV: 'development' } }));
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((item) => item.code === 'client_hash_pepper_dev'));
});

test('spawn：production 无 pepper → 退出码 1、stderr 含 CLIENT_HASH_PEPPER、不创建 museum.db', async () => {
  const dataDir = await makeTempDir('ink-museum-config-fail-');
  try {
    const state = await startProductionCli({ env: { NODE_ENV: 'production' }, dataDir });
    assert.equal(state.exitCode, 1);
    assert.match(state.stderr, /CLIENT_HASH_PEPPER/);
    assert.equal(fs.existsSync(path.join(dataDir, 'museum.db')), false);
  } finally {
    await removeDir(dataDir);
  }
});

test('spawn：非 production 有 dev pepper 警告但仍监听且首行含 listening on', async () => {
  const dataDir = await makeTempDir('ink-museum-config-warn-');
  try {
    const state = await startProductionCli({ env: { NODE_ENV: 'development' }, dataDir });
    assert.equal(state.exitCode, 1, 'CLI 被测试 kill 后退出码非 0 属正常');
    assert.match(state.stdout, /listening on /);
    assert.match(state.stdout, /开发盐/);
    assert.match(state.stdout, /警告 \d+ 条/);
  } finally {
    await removeDir(dataDir);
  }
});

test('spawn：production + 合法 pepper + 空 ADMIN_TOKEN → 警告管理端未启用且正常启动', async () => {
  const dataDir = await makeTempDir('ink-museum-config-admin-');
  try {
    const state = await startProductionCli({
      env: { NODE_ENV: 'production', CLIENT_HASH_PEPPER: PEPPER, ADMIN_TOKEN: '' },
      dataDir
    });
    assert.match(state.stdout, /listening on /);
    assert.match(state.stdout, /管理端未启用/);
    assert.equal(state.exitCode, 1, 'CLI 被测试 kill 后退出码非 0 属正常');
  } finally {
    await removeDir(dataDir);
  }
});

test('production 下 DATA_DIR 位于 PUBLIC_DIR 内 → error data_dir_inside_public；非 production 仅警告', async () => {
  const root = await makeTempDir('ink-museum-public-data-');
  try {
    const publicDir = path.join(root, 'public');
    const dataDir = path.join(publicDir, 'data');
    const prod = assertProductionConfig(resolveConfig({
      env: { NODE_ENV: 'production', CLIENT_HASH_PEPPER: PEPPER },
      overrides: { publicDir, dataDir }
    }));
    assert.equal(prod.ok, false);
    assert.ok(prod.errors.some((item) => item.code === 'data_dir_inside_public'));
    const dev = assertProductionConfig(resolveConfig({
      env: { NODE_ENV: 'development' },
      overrides: { publicDir, dataDir }
    }));
    assert.equal(dev.ok, true);
    assert.ok(dev.warnings.some((item) => item.code === 'data_dir_inside_public'));
    const outside = assertProductionConfig(resolveConfig({
      env: { NODE_ENV: 'production', CLIENT_HASH_PEPPER: PEPPER },
      overrides: { publicDir, dataDir: path.join(root, 'data') }
    }));
    assert.equal(outside.errors.some((item) => item.code === 'data_dir_inside_public'), false);
  } finally {
    await removeDir(root);
  }
});

test('ConfigError 携带错误列表与 exitCode', () => {
  const result = check({});
  const error = new ConfigError(result);
  assert.equal(error.name, 'ConfigError');
  assert.equal(error.code, 'invalid_config');
  assert.equal(error.exitCode, 1);
  assert.equal(error.results, result);
});
