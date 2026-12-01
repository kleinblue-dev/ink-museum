#!/usr/bin/env node
// 墨馆 v2 · 恢复脚本（零依赖 Node ≥22.5）
// 恢复前必须停止后端服务（SQLite WAL 文件被占用时恢复会损坏数据）。
//
// 用法：
//   node scripts/restore.mjs <备份.tar> [--data-dir <dir>] [--force] [--replace-images] [--dry-run] [--help]
//
// 安全策略：
//   - 先完整解析并校验 manifest.json / 数据库 sha256 / 图片 sha256，任一不符直接退出（不改任何文件）；
//   - 目标已有数据库时，默认拒绝；加 --force 会先把现有 DB 改名为 museum.db.bak-<时间戳> 再写入；
//   - 图片默认合并覆盖；加 --replace-images 会先把旧 images/ 整体改名为 images.bak-<时间戳>；
//   - 检测到 127.0.0.1:PORT 有服务在跑时提示先停服；--force 可忽略（不建议）。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { FORMAT, FORMAT_VERSION, parseTar, sha256Buffer } from './backup.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

const HELP = `墨馆 v2 · 恢复脚本（零依赖 Node）

用法：
  node scripts/restore.mjs <备份.tar> [选项]

选项：
  --data-dir <dir>    恢复目标数据目录（默认 $env:DATA_DIR 或 ./server/data）
  --force             目标已有数据库时允许覆盖（旧文件自动改名为 *.bak-<时间戳>）
  --replace-images    先用备份整体替换 images/（默认：合并覆盖同名文件）
  --dry-run           只校验备份并打印将执行的动作，不写任何文件
  --help, -h          显示本帮助

流程：校验备份 → 停服检查 → 备份旧库改名 → 原子写入 museum.db → 恢复 images/ → 完整性校验
提示：恢复前先停服：systemctl stop mozhu / docker compose -f deploy/docker-compose.yml down
`;

function nowStamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return String(bytes);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function parseArgs(argv) {
  const options = { archive: null, dataDir: null, force: false, replaceImages: false, dryRun: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--data-dir') options.dataDir = argv[++i];
    else if (arg === '--force') options.force = true;
    else if (arg === '--replace-images') options.replaceImages = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg.startsWith('-')) throw new Error(`未知参数：${arg}`);
    else if (!options.archive) options.archive = path.resolve(arg);
    else throw new Error(`多余的参数：${arg}`);
  }
  return options;
}

function resolveDataDir(explicit) {
  const raw = explicit || process.env.DATA_DIR || path.join(REPO_ROOT, 'server', 'data');
  return path.resolve(raw);
}

/** 检查本机端口是否有服务在监听（用于“停服提示”） */
function isPortOpen(host, port, timeoutMs = 600) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function writeFileAtomic(targetPath, data) {
  const dir = path.dirname(targetPath);
  await fsp.mkdir(dir, { recursive: true });
  const tempPath = path.join(dir, `.restore-${process.pid}-${Math.random().toString(16).slice(2)}.tmp`);
  const handle = await fsp.open(tempPath, 'w');
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fsp.rename(tempPath, targetPath);
  } catch (error) {
    await fsp.rm(tempPath, { force: true });
    throw error;
  }
}

function validateArchive(entries) {
  const byName = new Map();
  for (const entry of entries) if (entry.type === 'file') byName.set(entry.name, entry);
  const manifestEntry = byName.get('manifest.json');
  if (!manifestEntry) throw new Error('备份里没有 manifest.json，不是墨馆备份（或归档损坏）');
  let manifest;
  try {
    manifest = JSON.parse(manifestEntry.data.toString('utf8'));
  } catch {
    throw new Error('manifest.json 不是合法 JSON（归档损坏）');
  }
  if (manifest.format !== FORMAT) throw new Error(`备份格式不符：${manifest.format}（期望 ${FORMAT}）`);
  if (!Number.isInteger(manifest.formatVersion) || manifest.formatVersion > FORMAT_VERSION) {
    throw new Error(`备份格式版本 ${manifest.formatVersion} 高于本脚本支持的 ${FORMAT_VERSION}，请升级脚本`);
  }
  const dbFile = manifest?.database?.file;
  if (typeof dbFile !== 'string' || path.basename(dbFile) !== dbFile || dbFile.length === 0) {
    throw new Error('manifest.database.file 非法');
  }
  const dbEntry = byName.get(dbFile);
  if (!dbEntry) throw new Error(`备份缺少数据库文件 ${dbFile}`);
  if (dbEntry.data.length !== manifest.database.size) {
    throw new Error(`数据库大小不符：manifest=${manifest.database.size} 实际=${dbEntry.data.length}`);
  }
  const dbSha = sha256Buffer(dbEntry.data);
  if (dbSha !== manifest.database.sha256) {
    throw new Error(`数据库 sha256 校验失败：manifest=${manifest.database.sha256.slice(0, 16)}… 实际=${dbSha.slice(0, 16)}…`);
  }

  const imageList = Array.isArray(manifest?.images?.files) ? manifest.images.files : [];
  const imageFiles = new Map();
  for (const entry of entries) {
    if (entry.type !== 'file') continue;
    if (!entry.name.startsWith('images/')) continue;
    const relative = entry.name.slice('images/'.length);
    imageFiles.set(relative, entry);
  }
  let imageBytes = 0;
  for (const item of imageList) {
    if (typeof item.name !== 'string' || path.basename(item.name) !== item.name) {
      throw new Error(`manifest.images.files 条目非法：${JSON.stringify(item.name)}`);
    }
    const entry = imageFiles.get(item.name);
    if (!entry) throw new Error(`备份缺少图片 images/${item.name}`);
    if (entry.data.length !== item.size) throw new Error(`图片 ${item.name} 大小不符`);
    const sha = sha256Buffer(entry.data);
    if (sha !== item.sha256) throw new Error(`图片 ${item.name} sha256 校验失败`);
    imageBytes += item.size;
  }
  for (const name of imageFiles.keys()) {
    if (!imageList.some((item) => item.name === name)) {
      console.warn(`[restore] 警告：备份含未在 manifest 记录的图片 images/${name}，将一并恢复`);
    }
  }
  const legacyEntry = byName.get('legacy/scrolls.jsonl') ?? null;
  if (manifest.legacy && !legacyEntry) throw new Error('manifest 声明有 legacy/scrolls.jsonl，但备份里缺失');
  return { manifest, byName, dbEntry, imageList, imageFiles, imageBytes, legacyEntry };
}

async function verifyRestoredDatabase(dbPath, expectedTables) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath, { timeout: 5000 });
  try {
    const integrityRow = db.prepare('PRAGMA integrity_check').get();
    const integrity = integrityRow?.integrity_check ?? 'unknown';
    const tables = {};
    for (const tableName of Object.keys(expectedTables || {})) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tableName)) continue;
      try {
        const row = db.prepare(`SELECT COUNT(*) AS n FROM "${tableName}"`).get();
        tables[tableName] = Number(row?.n ?? 0);
      } catch { /* 表不存在则跳过 */ }
    }
    return { integrity, tables };
  } finally {
    db.close();
  }
}

async function runRestore(options) {
  if (!options.archive) throw new Error('缺少备份文件参数（用 --help 查看用法）');
  const archivePath = path.resolve(options.archive);
  let archiveStat;
  try {
    archiveStat = await fsp.stat(archivePath);
  } catch {
    throw new Error(`备份文件不存在：${archivePath}`);
  }
  if (!archiveStat.isFile()) throw new Error(`不是文件：${archivePath}`);
  if (archiveStat.size > 2 * 1024 * 1024 * 1024) {
    throw new Error(`备份文件 ${formatBytes(archiveStat.size)} 超过 2GB，请先手动拆分/解包（本脚本面向小馆规模）`);
  }

  console.log(`[restore] 读取备份 ${archivePath}（${formatBytes(archiveStat.size)}）`);
  const tarBuffer = await fsp.readFile(archivePath);
  const entries = parseTar(tarBuffer);
  const validated = validateArchive(entries);
  const { manifest, dbEntry, imageList, imageFiles, imageBytes, legacyEntry } = validated;

  console.log('[restore] 备份校验通过：');
  console.log(`  格式        ${manifest.format} v${manifest.formatVersion}（创建于 ${manifest.createdAt}）`);
  console.log(`  数据库      ${manifest.database.file}  ${formatBytes(manifest.database.size)}  snapshot=${manifest.database.snapshot}  integrity=${manifest.database.integrity}`);
  console.log(`  表计数      ${JSON.stringify(manifest.database.tables ?? {})}`);
  console.log(`  图片        ${imageList.length} 个（${formatBytes(imageBytes)}）`);
  console.log(`  legacy      ${manifest.legacy ? 'legacy/scrolls.jsonl（v1 迁移兜底）' : '无'}`);

  const dataDir = resolveDataDir(options.dataDir);
  const targetDb = path.join(dataDir, manifest.database.file);
  console.log(`[restore] 目标数据目录 ${dataDir}`);

  // 停服检查
  const port = Number(process.env.PORT || 8790);
  if (await isPortOpen('127.0.0.1', port)) {
    const tip = `检测到 127.0.0.1:${port} 有服务在运行（可能是墨馆后端）。恢复前请先停服：systemctl stop mozhu / docker compose -f deploy/docker-compose.yml down`;
    if (!options.force) throw new Error(`${tip}\n如确认要在线恢复，加 --force（不推荐：可能导致数据损坏）`);
    console.warn(`[restore] 警告：${tip}（已加 --force，继续）`);
  }

  const existingDb = fs.existsSync(targetDb);
  const existingImagesDir = fs.existsSync(path.join(dataDir, 'images'));
  if (options.dryRun) {
    console.log('[restore] --dry-run：以下动作将不会执行');
    console.log(`  - 写入 ${targetDb}${existingDb ? '（已存在：--force 时会先改名为 *.bak-<时间戳>）' : ''}`);
    console.log(`  - 恢复图片到 ${path.join(dataDir, 'images')}（${options.replaceImages && existingImagesDir ? '先整目录替换' : '合并覆盖'}）`);
    if (legacyEntry) console.log(`  - 写入 ${path.join(dataDir, 'scrolls.jsonl')}`);
    console.log('[restore] dry-run 校验通过，未写任何文件。');
    return;
  }
  if (existingDb && !options.force) {
    throw new Error(`目标数据库已存在：${targetDb}\n加 --force 覆盖（旧库会先改名为 ${path.basename(targetDb)}.bak-<时间戳>）`);
  }

  await fsp.mkdir(dataDir, { recursive: true });
  const stamp = nowStamp();

  // 1) 旧数据库改名保留（而不是直接删除）
  if (existingDb) {
    const backupName = `${targetDb}.bak-${stamp}`;
    await fsp.rename(targetDb, backupName);
    console.log(`[restore] 旧数据库已保留：${backupName}`);
  }
  // 清理可能存在的陈旧 WAL/SHM（属于旧库）
  for (const suffix of ['-wal', '-shm']) {
    await fsp.rm(`${targetDb}${suffix}`, { force: true });
  }

  // 2) 原子写入新数据库
  await writeFileAtomic(targetDb, dbEntry.data);
  console.log(`[restore] 已写入数据库：${targetDb}`);

  // 3) 图片
  const imagesDir = path.join(dataDir, 'images');
  if (options.replaceImages && existingImagesDir) {
    const oldImages = path.join(dataDir, `images.bak-${stamp}`);
    await fsp.rename(imagesDir, oldImages);
    console.log(`[restore] 旧图片目录已保留：${oldImages}`);
  }
  await fsp.mkdir(imagesDir, { recursive: true });
  let restoredImages = 0;
  for (const [relative, entry] of imageFiles.entries()) {
    const target = path.join(imagesDir, relative);
    const relativeCheck = path.relative(imagesDir, target);
    if (relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) {
      throw new Error(`图片路径越界（疑似恶意备份）：${relative}`);
    }
    await writeFileAtomic(target, entry.data);
    restoredImages += 1;
  }
  console.log(`[restore] 已恢复图片 ${restoredImages} 个`);

  // 4) legacy JSONL（v1 迁移兜底）
  if (legacyEntry) {
    const legacyTarget = path.join(dataDir, 'scrolls.jsonl');
    if (fs.existsSync(legacyTarget) && !options.force) {
      console.warn(`[restore] ${legacyTarget} 已存在，跳过 legacy 恢复（--force 可覆盖）`);
    } else {
      await writeFileAtomic(legacyTarget, legacyEntry.data);
      console.log(`[restore] 已写入 legacy：${legacyTarget}`);
    }
  }

  // 5) 完整性校验
  console.log('[restore] 校验恢复后的数据库…');
  try {
    const { integrity, tables } = await verifyRestoredDatabase(targetDb, manifest.database.tables);
    console.log(`  integrity_check = ${integrity}`);
    console.log(`  表计数 = ${JSON.stringify(tables)}`);
    if (integrity !== 'ok') throw new Error(`integrity_check 不是 ok：${integrity}`);
  } catch (error) {
    if (String(error.message).includes('integrity_check')) throw error;
    console.warn(`[restore] 警告：无法用 node:sqlite 校验（${error.message}），请启动后访问 /api/health 复核`);
  }

  console.log('[restore] 恢复完成。下一步：');
  console.log('  1) 启动服务：systemctl start mozhu（或 docker compose -f deploy/docker-compose.yml up -d）');
  console.log(`  2) 健康检查：curl -fsS http://127.0.0.1:${port}/api/health`);
  console.log(`  3) 确认数据：浏览馆藏/记录页，或查看 ${dataDir} 下 images/ 数量`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  await runRestore(options);
}

const isMain = process.argv[1] && new URL(import.meta.url).href === new URL(`file://${path.resolve(process.argv[1]).replaceAll('\\', '/')}`).href;
if (isMain) {
  main().catch((error) => {
    console.error(`[restore] 失败：${error?.message ?? error}`);
    process.exitCode = 1;
  });
}