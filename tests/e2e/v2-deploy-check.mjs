// 墨馆 v2 · 部署门检查（QA）：备份→恢复 dry-run / docker compose config / 镜像 / public-demo 自检
// 用法：node tests/e2e/v2-deploy-check.mjs   产物：_qa-artifacts/v2-final/deploy/deploy-check.json
import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { PROJECT_ROOT, spawnQaServer, nowIso, rel } from './harness.mjs';

const OUT = path.join(PROJECT_ROOT, '_qa-artifacts', 'v2-final', 'deploy');
const TMP_SRC = path.join(process.env.TEMP || '', 'im-qa-deploy-src');
const TMP_RESTORE = path.join(process.env.TEMP || '', 'im-qa-deploy-restore');
const BASE = 'http://127.0.0.1:8789';
const checks = [];
function check(id, pass, detail) {
  checks.push({ id, status: pass ? 'pass' : 'fail', detail: detail === undefined ? '' : String(detail).slice(0, 800) });
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' :: ' + String(detail || '').slice(0, 300));
}
function run(cmd, args, options = {}) {
  const { timeout = 180000, cwd = PROJECT_ROOT } = options;
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, shell: false });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '', error: res.error ? String(res.error.message) : null };
}
async function saveLog(name, text) { await writeFile(path.join(OUT, name), String(text || ''), 'utf8'); }

await mkdir(OUT, { recursive: true });
await rm(TMP_SRC, { recursive: true, force: true }).catch(() => {});
await rm(TMP_RESTORE, { recursive: true, force: true }).catch(() => {});
await mkdir(TMP_SRC, { recursive: true });

// 1) 起干净 server 造数据（临时 DATA_DIR）
let server = null;
try {
  server = await spawnQaServer({
    baseURL: BASE, entryRel: 'server/index.mjs',
    env: {
      DATA_DIR: TMP_SRC, ADMIN_TOKEN: 'qa-admin', CLIENT_HASH_PEPPER: 'qa-pepper',
      SAVE_LIMIT_MAX: '200', READ_LIMIT_MAX: '100000', REPORT_LIMIT_MAX: '500', AGENT_LIMIT_MAX: '500', AGENT_MODE: 'scripted',
    },
    serverLogPath: path.join(OUT, 'deploy-server.log'),
  });
  const client = 'im_qa' + 'a'.repeat(14);
  const body = {
    kind: 'screening', clientId: client,
    payload: { phq9: [1, 2, 1, 2, 1, 2, 1, 2, 1], gad7: [1, 2, 1, 2, 1, 2, 1], sleep: 2, startedAt: new Date(Date.now() - 90000).toISOString(), finishedAt: new Date().toISOString(), durationMs: 60000 },
    consent: { store: true, research: false },
  };
  const res = await fetch(BASE + '/api/reports', { method: 'POST', headers: { 'content-type': 'application/json', 'x-client-id': client }, body: JSON.stringify(body) });
  check('deploy.db.seed', res.status === 201, 'POST /api/reports status=' + res.status);
  const dbPath = path.join(TMP_SRC, 'museum.db');
  check('deploy.db.exists', existsSync(dbPath), rel(dbPath) + ' size=' + (existsSync(dbPath) ? (await stat(dbPath)).size : 0));
} catch (err) {
  check('deploy.server', false, String(err && err.message ? err.message : err));
} finally {
  if (server) await server.stop().catch(() => {});
}

// 2) 备份
const backupDir = path.join(OUT, 'backups');
await mkdir(backupDir, { recursive: true });
const backup = run(process.execPath, ['scripts/backup.mjs', '--data-dir', TMP_SRC, '--out-dir', backupDir, '--json']);
await saveLog('backup.log', backup.stdout + '\n' + backup.stderr);
let tarPath = null;
try {
  const entries = await readFile(path.join(backupDir, 'last-backup.json'), 'utf8').catch(() => null);
  if (entries) {
    const parsed = JSON.parse(entries);
    tarPath = parsed.path || parsed.tar || parsed.file || null;
  }
} catch { tarPath = null; }
if (!tarPath) {
  const dir = await import('node:fs/promises').then((m) => m.readdir(backupDir));
  const tarName = dir.find((name) => name.endsWith('.tar'));
  if (tarName) tarPath = path.join(backupDir, tarName);
}
const backupJsonLine = backup.stdout.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('{')).pop();
let backupInfo = null;
try { backupInfo = backupJsonLine ? JSON.parse(backupJsonLine) : null; } catch { backupInfo = null; }
if (!tarPath && backupInfo) tarPath = backupInfo.path || backupInfo.tar || null;
const tarSize = tarPath && existsSync(tarPath) ? (await stat(tarPath)).size : 0;
check('deploy.backup', backup.status === 0 && tarSize > 1000, 'exit=' + backup.status + ' tar=' + (tarPath ? rel(tarPath) : 'missing') + ' size=' + tarSize);

// 3) 恢复 dry-run（不改文件）
if (tarPath && existsSync(tarPath)) {
  const restore = run(process.execPath, ['scripts/restore.mjs', tarPath, '--data-dir', TMP_RESTORE, '--dry-run']);
  await saveLog('restore-dryrun.log', restore.stdout + '\n' + restore.stderr);
  check('deploy.restoreDryRun', restore.status === 0 && /dry|DRY|校验|通过|OK/i.test(restore.stdout + restore.stderr), 'exit=' + restore.status + ' tail=' + (restore.stdout + restore.stderr).trim().split('\n').slice(-2).join(' | '));
} else {
  check('deploy.restoreDryRun', false, '无备份 tar，未测');
}

// 4) docker compose config
const compose = run('docker', ['compose', '-f', 'deploy/docker-compose.yml', 'config']);
await saveLog('compose-config.log', compose.stdout + '\n' + compose.stderr);
check('deploy.composeConfig', compose.status === 0, 'exit=' + compose.status + ' err=' + (compose.stderr || '').trim().slice(0, 200));

// 5) docker 镜像可复用 / 环境
const images = run('docker', ['images']);
await saveLog('docker-images.log', images.stdout + '\n' + images.stderr);
const hasImage = /ink[-_]?museum/i.test(images.stdout);
check('deploy.dockerImage', images.status === 0 && hasImage, hasImage ? '镜像存在（ink-museum）' : '未发现 ink-museum 镜像（docker 可用；构建受环境限制时标未测）');
const dockerVersion = run('docker', ['--version']);
check('deploy.dockerAvailable', dockerVersion.status === 0, (dockerVersion.stdout || '').trim());

// 6) public-demo 自检（-NoTunnel -SelfTest）
const demo = run('powershell', ['-ExecutionPolicy', 'Bypass', '-File', 'scripts/public-demo.ps1', '-NoTunnel', '-SelfTest'], { timeout: 180000 });
await saveLog('public-demo-selftest.log', demo.stdout + '\n' + demo.stderr);
check('deploy.publicDemoSelfTest', demo.status === 0, 'exit=' + demo.status + ' tail=' + (demo.stdout + demo.stderr).trim().split('\n').slice(-3).join(' | ').slice(0, 400));

await rm(TMP_SRC, { recursive: true, force: true }).catch(() => {});
await rm(TMP_RESTORE, { recursive: true, force: true }).catch(() => {});
const payload = {
  kind: 'ink-museum-v2-deploy-check',
  capturedAt: nowIso(),
  checks,
  summary: { checks: checks.length, pass: checks.filter((c) => c.status === 'pass').length, fail: checks.filter((c) => c.status === 'fail').length },
  backup: backupInfo,
};
await writeFile(path.join(OUT, 'deploy-check.json'), JSON.stringify(payload, null, 2), 'utf8');
console.log('[deploy-check] checks=' + checks.length + ' pass=' + payload.summary.pass + ' fail=' + payload.summary.fail + ' JSON=' + rel(path.join(OUT, 'deploy-check.json')));
process.exitCode = payload.summary.fail > 0 ? 1 : 0;