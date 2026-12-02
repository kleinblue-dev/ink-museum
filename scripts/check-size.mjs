#!/usr/bin/env node
// 墨馆 v2.1 · 零依赖行数门禁（R-17）
// 用法：node scripts/check-size.mjs [--root <dir>] [--limit <relative>=<n>]...
// 行数口径与 wc -l 一致：\n 计数 + 1（空文件为 0 行）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..');

export const DEFAULT_LIMITS = Object.freeze({
  'js/journey.js': 1800,
  'js/ink/engine.js': 1600,
  'server/app.mjs': 700,
  'server/routes-v2.mjs': 700,
  'server/store.mjs': 700,
  'server/routes-admin.mjs': 600,
  // 基线遗留文件：v2.0 快照即已超过通用 600 行；阈值取当前基线 + 少量余量，防止继续膨胀。
  'js/report-ui.js': 800,
  'js/state.js': 700,
  'js/main.js': 650
});

/** 通用上限：其他 js/*.js（含 js/admin/*.js）与 server/*.mjs 为 600；content/*.js 为 1200 */
export function limitFor(relative, overrides = {}) {
  if (Object.prototype.hasOwnProperty.call(overrides, relative)) return Number(overrides[relative]);
  if (Object.prototype.hasOwnProperty.call(DEFAULT_LIMITS, relative)) return DEFAULT_LIMITS[relative];
  if (/^content\/[^/]+\.js$/.test(relative)) return 1200;
  if (/^js\/[^/]+\.js$/.test(relative) || /^js\/admin\/[^/]+\.js$/.test(relative)) return 600;
  if (/^server\/[^/]+\.mjs$/.test(relative)) return 600;
  return null;
}

function lineCount(text) {
  if (text.length === 0) return 0;
  const newlines = (text.match(/\n/g) ?? []).length;
  return newlines + (text.endsWith('\n') ? 0 : 1);
}

function collectFiles(root) {
  const files = [];
  for (const dir of ['js', 'server', 'content']) {
    const absDir = path.join(root, dir);
    if (!fs.existsSync(absDir)) continue;
    const walk = (current) => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const abs = path.join(current, entry.name);
        if (entry.isDirectory()) {
          if (dir === 'js' && entry.name === 'ink') walk(abs);
          continue;
        }
        if (!/\.(js|mjs)$/.test(entry.name)) continue;
        const relative = path.relative(root, abs).split(path.sep).join('/');
        if (limitFor(relative) !== null) files.push(relative);
      }
    };
    walk(absDir);
  }
  return files.sort();
}

export function parseArgs(argv) {
  const options = { root: DEFAULT_ROOT, overrides: {}, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') options.root = path.resolve(argv[++i]);
    else if (arg === '--limit') {
      const pair = String(argv[++i] || '');
      const index = pair.indexOf('=');
      if (index <= 0) throw new Error(`--limit 需要 <relative>=<n>，收到 ${JSON.stringify(pair)}`);
      options.overrides[pair.slice(0, index)] = Number(pair.slice(index + 1));
    } else if (arg === '--json') options.json = true;
    else throw new Error(`未知参数：${arg}`);
  }
  return options;
}

export function runCheckSize(options = parseArgs(process.argv.slice(2))) {
  const root = options.root ?? DEFAULT_ROOT;
  const overrides = options.overrides ?? {};
  const files = collectFiles(root).filter((relative) => Object.keys(overrides).length === 0 || Object.prototype.hasOwnProperty.call(overrides, relative));
  const violations = [];
  const checked = [];
  for (const relative of files) {
    const abs = path.join(root, relative);
    const count = lineCount(fs.readFileSync(abs, 'utf8'));
    const limit = limitFor(relative, overrides);
    checked.push({ file: relative, lines: count, limit });
    if (count > limit) violations.push({ file: relative, lines: count, limit, excess: count - limit });
  }
  return { ok: violations.length === 0, root, checked, violations };
}

function main() {
  let result;
  try {
    result = runCheckSize();
  } catch (error) {
    console.error('check-size 参数错误：' + (error && error.message ? error.message : error));
    process.exit(2);
  }
  for (const item of result.violations) {
    console.error(`${item.file} ${item.lines} 超出 ${item.excess} 行（上限 ${item.limit}）`);
  }
  if (!result.ok) process.exit(1);
  console.log(`check-size PASS：${result.checked.length} 个文件均未超行数上限`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
