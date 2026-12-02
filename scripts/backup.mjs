#!/usr/bin/env node
// 墨馆 v2 · 备份脚本（零依赖 Node ≥22.5；SQLite 优先用 node:sqlite 的 VACUUM INTO）
//
// 产物：<OUT_DIR>/ink-museum-backup-<UTC时间戳>.tar
//   ├─ museum.db                 # VACUUM INTO 快照（一致性快照，可在线执行）
//   ├─ images/<id>.<webp|png>    # 画卷图片（原样）
//   ├─ legacy/scrolls.jsonl      # 若存在 v1 JSONL（迁移兜底，可选）
//   └─ manifest.json             # 格式/版本/大小/sha256/完整性/表计数（恢复前校验用）
//
// 用法：
//   node scripts/backup.mjs [--data-dir <dir>] [--out-dir <dir>] [--db <file>] [--json] [--help]
//
// 默认：
//   DATA_DIR = $env:DATA_DIR 或 ./server/data
//   OUT_DIR  = ./backups
//   数据库    = $DATA_DIR/museum.db（不存在时尝试 ink-museum.db / *.db 并打印候选）
//
// 说明：后端运行中也可备份（VACUUM INTO 取一致性快照）；恢复时必须先停服（见 restore.mjs）。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SERVER_VERSION } from '../server/config.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
export const FORMAT = 'ink-museum-backup';
export const FORMAT_VERSION = 1;
const DB_CANDIDATES = ['museum.db', 'ink-museum.db', 'data.db'];

const HELP = `墨馆 v2 · 备份脚本（零依赖 Node）

用法：
  node scripts/backup.mjs [选项]

选项：
  --data-dir <dir>   数据目录（默认 $env:DATA_DIR 或 ./server/data）
  --out-dir <dir>    备份输出目录（默认 ./backups，自动创建）
  --db <file>        显式指定 SQLite 数据库文件（默认在数据目录里探测 museum.db 等）
  --json             只输出一行机器可读 JSON 摘要（便于 CI/脚本）
  --keep-days <n>    备份成功后删除早于 n 天的历史备份（正整数）
  --help, -h         显示本帮助

备份内容：SQLite（VACUUM INTO 一致性快照）+ images/ + 可选 legacy/scrolls.jsonl + manifest.json
产物为未压缩 tar（零依赖自实现），恢复用 node scripts/restore.mjs <备份.tar>。

示例：
  node scripts/backup.mjs
  node scripts/backup.mjs --data-dir /var/lib/mozhu --out-dir /var/backups/mozhu
  node scripts/backup.mjs --json
`;

function nowStamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return String(bytes);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// ---------------------------------------------------------------------------
// 最小 USTAR 写入/解析（仅用于本备份格式；不依赖系统 tar/zip）
// ---------------------------------------------------------------------------
function octalField(value, length) {
  const text = Math.trunc(value).toString(8);
  if (text.length > length - 1) throw new Error(`tar 字段溢出：${value}`);
  return `${text.padStart(length - 1, '0')}\0`;
}

function checksumField(value) {
  return `${value.toString(8).padStart(6, '0')}\0 `;
}

export function createTarHeader(name, size, mtimeMs = Date.now(), { type = '0', mode = 0o644, uid = 0, gid = 0 } = {}) {
  const buffer = Buffer.alloc(512, 0);
  let fileName = String(name).replaceAll('\\', '/');
  let prefix = '';
  if (Buffer.byteLength(fileName, 'utf8') > 100) {
    let split = -1;
    for (let i = fileName.length - 1; i >= 0; i -= 1) {
      if (fileName[i] !== '/') continue;
      const head = fileName.slice(0, i);
      const tail = fileName.slice(i + 1);
      if (Buffer.byteLength(head, 'utf8') <= 155 && Buffer.byteLength(tail, 'utf8') <= 100) {
        split = i;
        break;
      }
    }
    if (split < 0) throw new Error(`tar 文件名过长：${name}`);
    prefix = fileName.slice(0, split);
    fileName = fileName.slice(split + 1);
  }
  buffer.write(fileName, 0, 100, 'utf8');
  buffer.write(octalField(mode, 8), 100, 8, 'ascii');
  buffer.write(octalField(uid, 8), 108, 8, 'ascii');
  buffer.write(octalField(gid, 8), 116, 8, 'ascii');
  buffer.write(octalField(size, 12), 124, 12, 'ascii');
  buffer.write(octalField(Math.floor(mtimeMs / 1000), 12), 136, 12, 'ascii');
  buffer.write('        ', 148, 8, 'ascii'); // 校验和先占 8 空格
  buffer.write(type, 156, 1, 'ascii');
  buffer.write('ustar\0', 257, 6, 'ascii');
  buffer.write('00', 263, 2, 'ascii');
  buffer.write('root', 265, 32, 'ascii');
  buffer.write('root', 297, 32, 'ascii');
  buffer.write(octalField(0, 8), 329, 8, 'ascii');
  buffer.write(octalField(0, 8), 337, 8, 'ascii');
  if (prefix) buffer.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (const byte of buffer) sum += byte;
  buffer.write(checksumField(sum), 148, 8, 'ascii');
  return buffer;
}

function readTarString(buffer, offset, length) {
  const slice = buffer.subarray(offset, offset + length);
  const nul = slice.indexOf(0);
  const text = (nul === -1 ? slice : slice.subarray(0, nul)).toString('utf8');
  return text;
}

/** 解析本备份格式用的 USTAR tar（只依赖 Node，限常规文件/目录） */
export function parseTar(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('parseTar 需要 Buffer');
  const entries = [];
  let offset = 0;
  let count = 0;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    let allZero = true;
    for (const byte of header) {
      if (byte !== 0) { allZero = false; break; }
    }
    if (allZero) break; // 结束块
    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    const sizeText = readTarString(header, 124, 12).trim();
    const size = sizeText ? Number.parseInt(sizeText, 8) : 0;
    const type = String.fromCharCode(header[156] || 0x30);
    const expectedChecksum = Number.parseInt(readTarString(header, 148, 8).trim(), 8);
    let sum = 0;
    for (let i = 0; i < 512; i += 1) sum += i >= 148 && i < 156 ? 32 : header[i];
    if (Number.isFinite(expectedChecksum) && expectedChecksum !== sum) {
      throw new Error(`tar 头校验和失败：${fullName}`);
    }
    if (!Number.isInteger(size) || size < 0) throw new Error(`tar 条目大小非法：${fullName}`);
    offset += 512;
    if (type === '0' || type === '\0' || type === '7') {
      if (offset + size > buffer.length) throw new Error(`tar 文件被截断：${fullName}`);
      entries.push({ name: fullName, type: 'file', size, data: buffer.subarray(offset, offset + size) });
    } else if (type === '5') {
      entries.push({ name: fullName, type: 'dir', size: 0 });
    }
    offset += Math.ceil(size / 512) * 512;
    count += 1;
    if (count > 100000) throw new Error('tar 条目过多，疑似损坏');
  }
  return entries;
}

async function writeTarFile(targetPath, entriesIterator) {
  const handle = await fsp.open(targetPath, 'w');
  let total = 0;
  try {
    for await (const entry of entriesIterator) {
      const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
      const header = createTarHeader(entry.name, data.length, entry.mtimeMs ?? Date.now());
      await handle.write(header);
      await handle.write(data);
      const pad = (512 - (data.length % 512)) % 512;
      if (pad > 0) await handle.write(Buffer.alloc(pad));
      total += 512 + data.length + pad;
    }
    await handle.write(Buffer.alloc(1024)); // 两个结束块
    total += 1024;
    await handle.sync();
  } finally {
    await handle.close();
  }
  return total;
}

// ---------------------------------------------------------------------------
// 备份主流程
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const options = { dataDir: null, outDir: null, dbPath: null, json: false, help: false, keepDays: 0 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--data-dir') options.dataDir = argv[++i];
    else if (arg === '--out-dir') options.outDir = argv[++i];
    else if (arg === '--db') options.dbPath = argv[++i];
    else if (arg === '--keep-days') {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value <= 0) throw new Error('--keep-days 必须是正整数');
      options.keepDays = value;
    } else if (arg === '--json') options.json = true;
    else throw new Error(`未知参数：${arg}（用 --help 查看）`);
  }
  return options;
}

function resolveDataDir(explicit) {
  const raw = explicit || process.env.DATA_DIR || path.join(REPO_ROOT, 'server', 'data');
  return path.resolve(raw.startsWith('.') || path.isAbsolute(raw) ? raw : raw, '.');
}

async function findDatabaseFile(dataDir) {
  for (const candidate of DB_CANDIDATES) {
    const full = path.join(dataDir, candidate);
    try {
      const stat = await fsp.stat(full);
      if (stat.isFile()) return full;
    } catch { /* 继续找 */ }
  }
  // 兜底：数据目录下任意 .db（排除 -wal/-shm）
  try {
    const names = await fsp.readdir(dataDir);
    const dbLike = names.filter((name) => name.endsWith('.db') && !name.includes('-wal') && !name.includes('-shm'));
    for (const name of dbLike) {
      const full = path.join(dataDir, name);
      const stat = await fsp.stat(full);
      if (stat.isFile()) return full;
    }
  } catch { /* 目录不存在 */ }
  return null;
}

async function listImageFiles(imagesDir) {
  const files = [];
  let skipped = 0;
  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) { skipped += 1; continue; }
      if (entry.isDirectory()) { await walk(full, `${prefix}${entry.name}/`); continue; }
      if (!entry.isFile()) continue;
      files.push({ absolute: full, relative: `${prefix}${entry.name}` });
    }
  }
  await walk(imagesDir, '');
  return { files, skipped };
}

async function vacuumDatabase(dbPath, targetPath, log) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath, { timeout: 5000 });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    if (fs.existsSync(targetPath)) await fsp.rm(targetPath, { force: true });
    const escaped = targetPath.replaceAll("'", "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    const integrityRows = db.prepare('PRAGMA integrity_check').all();
    const integrity = integrityRows?.[0]?.integrity_check ?? 'unknown';
    const tableRows = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
    const tables = {};
    for (const row of tableRows) {
      const tableName = row.name;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tableName)) continue;
      if (tableName.startsWith('sqlite_')) continue;
      try {
        const countRow = db.prepare(`SELECT COUNT(*) AS n FROM "${tableName}"`).get();
        tables[tableName] = Number(countRow?.n ?? 0);
      } catch { /* 虚拟表等跳过 */ }
    }
    return { mode: 'vacuum', integrity, tables };
  } finally {
    db.close();
  }
}

/** 按 mtime 清理过期备份；只匹配本脚本的归档命名，避免误删其他文件 */
export async function pruneBackups(outDir, keepDays) {
  if (!Number.isInteger(keepDays) || keepDays <= 0) return [];
  const names = await fsp.readdir(outDir).catch(() => []);
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  const pruned = [];
  for (const name of names) {
    if (!/^ink-museum-backup-\d{8}T\d{6}Z\.tar$/.test(name)) continue;
    const abs = path.join(outDir, name);
    try {
      const stat = await fsp.stat(abs);
      if (stat.mtimeMs < cutoff) {
        await fsp.rm(abs, { force: true });
        pruned.push(name);
      }
    } catch {
      /* 文件已消失则跳过 */
    }
  }
  return pruned.sort();
}

async function runBackup(options) {
  const log = (message) => {
    if (!options.json) console.log(`[backup] ${message}`);
  };
  const stamp = nowStamp();
  const dataDir = resolveDataDir(options.dataDir);
  const outDir = path.resolve(options.outDir || process.env.BACKUP_OUT_DIR || path.join(REPO_ROOT, 'backups'));
  const explicitDb = options.dbPath ? path.resolve(options.dbPath) : null;

  log(`数据目录 ${dataDir}`);
  log(`输出目录 ${outDir}`);

  let stat;
  try {
    stat = await fsp.stat(dataDir);
  } catch {
    throw new Error(`数据目录不存在：${dataDir}（先启动一次后端生成 museum.db，或用 --data-dir 指定）`);
  }
  if (!stat.isDirectory()) throw new Error(`--data-dir 不是目录：${dataDir}`);

  const dbPath = explicitDb || await findDatabaseFile(dataDir);
  if (!dbPath) {
    throw new Error(`在 ${dataDir} 找不到 SQLite 数据库（找过 ${DB_CANDIDATES.join(' / ')} 与 *.db）。提示：先启动一次「node server/index.mjs」，或用 --db 指定。`);
  }
  if (!fs.existsSync(dbPath)) throw new Error(`数据库文件不存在：${dbPath}`);
  log(`数据库 ${dbPath}`);

  await fsp.mkdir(outDir, { recursive: true });
  const stagingDir = path.join(outDir, `.staging-${stamp}-${process.pid}`);
  await fsp.mkdir(stagingDir, { recursive: true });
  const stagingDb = path.join(stagingDir, path.basename(dbPath));
  const archiveName = `ink-museum-backup-${stamp}.tar`;
  const archivePath = path.join(outDir, archiveName);
  const tempArchive = path.join(outDir, `.tmp-${archiveName}`);

  try {
    // 1) 数据库一致性快照
    let dbInfo;
    try {
      const vacuumResult = await vacuumDatabase(dbPath, stagingDb, log);
      dbInfo = { ...vacuumResult, file: path.basename(dbPath) };
      log(`SQLite VACUUM INTO 完成（integrity=${vacuumResult.integrity}，表=${JSON.stringify(vacuumResult.tables)}）`);
    } catch (error) {
      log(`node:sqlite 不可用或 VACUUM 失败（${error.message}），回退为直接复制数据库文件`);
      await fsp.copyFile(dbPath, stagingDb);
      dbInfo = { mode: 'copy', file: path.basename(dbPath), integrity: 'not-checked', tables: {} };
      if (fs.existsSync(`${dbPath}-wal`)) {
        log('警告：检测到 -wal 文件，直接复制可能缺少尚未 checkpoint 的数据；建议停服后备份');
      }
    }
    const dbData = await fsp.readFile(stagingDb);
    const dbSha256 = sha256Buffer(dbData);

    // 2) 图片清单
    const imagesDir = path.join(dataDir, 'images');
    const { files: imageFiles, skipped } = await listImageFiles(imagesDir);
    if (skipped > 0) log(`警告：跳过 ${skipped} 个符号链接`);
    log(`图片 ${imageFiles.length} 个（${formatBytes(imageFiles.reduce((sum, file) => sum + fs.statSync(file.absolute).size, 0))}）`);

    // 3) legacy v1 JSONL
    const legacyPath = path.join(dataDir, 'scrolls.jsonl');
    const hasLegacy = fs.existsSync(legacyPath);

    // 4) 生成 tar（manifest 最后写入，先收集文件 sha256）
    const imageManifest = [];
    let imageBytes = 0;
    let archiveBytes = 0;
    let written = 0;
    async function* entries() {
      yield { name: dbInfo.file, data: dbData, mtimeMs: Date.now() };
      for (const file of imageFiles) {
        const data = await fsp.readFile(file.absolute);
        const item = { name: file.relative, size: data.length, sha256: sha256Buffer(data) };
        imageManifest.push(item);
        imageBytes += data.length;
        yield { name: `images/${file.relative}`, data, mtimeMs: fs.statSync(file.absolute).mtimeMs };
        written += 1;
        if (!options.json && written % 100 === 0) log(`已打包图片 ${written}/${imageFiles.length}`);
      }
      if (hasLegacy) {
        const data = await fsp.readFile(legacyPath);
        yield { name: 'legacy/scrolls.jsonl', data, mtimeMs: fs.statSync(legacyPath).mtimeMs };
      }
      const manifest = {
        format: FORMAT,
        formatVersion: FORMAT_VERSION,
        createdAt: new Date().toISOString(),
        app: { name: 'ink-museum', version: SERVER_VERSION },
        dataDir,
        database: {
          file: dbInfo.file,
          size: dbData.length,
          sha256: dbSha256,
          snapshot: dbInfo.mode,
          integrity: dbInfo.integrity,
          tables: dbInfo.tables
        },
        images: { count: imageManifest.length, bytes: imageBytes, files: imageManifest },
        legacy: hasLegacy ? { file: 'legacy/scrolls.jsonl' } : null
      };
      yield { name: 'manifest.json', data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8'), mtimeMs: Date.now() };
    }

    archiveBytes = await writeTarFile(tempArchive, entries());
    await fsp.rename(tempArchive, archivePath);
    const archiveSha256 = sha256Buffer(await fsp.readFile(archivePath));
    const pruned = await pruneBackups(outDir, options.keepDays);
    if (pruned.length > 0) log(`已清理 ${pruned.length} 份过期备份：${pruned.join(', ')}`);

    const summary = {
      ok: true,
      archive: archivePath,
      name: archiveName,
      bytes: archiveBytes,
      sha256: archiveSha256,
      database: { path: dbPath, file: dbInfo.file, snapshot: dbInfo.mode, integrity: dbInfo.integrity, tables: dbInfo.tables },
      images: { count: imageManifest.length, bytes: imageBytes },
      legacy: hasLegacy ? 'legacy/scrolls.jsonl' : null,
      pruned,
      prunedCount: pruned.length,
      createdAt: new Date().toISOString()
    };
    if (options.json) {
      console.log(JSON.stringify(summary));
    } else {
      log(`备份完成：${archivePath}`);
      log(`大小 ${formatBytes(archiveBytes)}，sha256 ${archiveSha256.slice(0, 16)}…`);
      log(`恢复：node scripts/restore.mjs "${archivePath}" --data-dir "${dataDir}"（恢复前请先停服）`);
    }
    return summary;
  } finally {
    await fsp.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(tempArchive, { force: true }).catch(() => {});
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  await runBackup(options);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().catch((error) => {
    console.error(`[backup] 失败：${error?.message ?? error}`);
    process.exitCode = 1;
  });
}