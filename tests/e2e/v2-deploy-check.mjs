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
function check(id, pass, detail, status) {
  const resolved = status || (pass ? 'pass' : 'fail');
  checks.push({ id, status: resolved, detail: detail === undefined ? '' : String(detail).slice(0, 800) });
  console.log((resolved === 'pass' ? 'PASS ' : resolved === 'pending' ? 'pending' : 'FAIL ') + id + ' :: ' + String(detail || '').slice(0, 300));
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
// 用 docker image inspect 判断本版本精确 tag 是否存在：
// docker images 的 Repository / Tag 是两列，无法用 "name:tag" 文本匹配；
// 而只按 /ink-museum/ 模糊匹配会把旧镜像（如 ink-museum:dev）当成已就绪，
// 随后 docker run ink-museum:2.1.1 必然 125，把「环境限制」误判成源码缺陷。
const imageInspect = run('docker', ['image', 'inspect', 'ink-museum:2.1.1']);
const hasImage = imageInspect.status === 0;
if (images.status !== 0) {
  check('deploy.dockerImage', false, 'docker images 执行失败，未测', 'pending');
} else if (!hasImage) {
  check('deploy.dockerImage', false, '未构建 ink-museum:2.1.1（离线/无法拉取基础镜像时属环境限制，CI 的 docker job 覆盖）', 'pending');
} else {
  check('deploy.dockerImage', true, '镜像存在（ink-museum:2.1.1）');
}
const dockerVersion = run('docker', ['--version']);
check('deploy.dockerAvailable', dockerVersion.status === 0, (dockerVersion.stdout || '').trim());

// 6) public-demo 自检（-NoTunnel -SelfTest）
const demo = run('powershell', ['-ExecutionPolicy', 'Bypass', '-File', 'scripts/public-demo.ps1', '-NoTunnel', '-SelfTest'], { timeout: 180000 });
await saveLog('public-demo-selftest.log', demo.stdout + '\n' + demo.stderr);
check('deploy.publicDemoSelfTest', demo.status === 0, 'exit=' + demo.status + ' tail=' + (demo.stdout + demo.stderr).trim().split('\n').slice(-3).join(' | ').slice(0, 400));

// 7) v2.1 备份保留期 + 恢复演练
if (tarPath && existsSync(tarPath)) {
  const kept = run(process.execPath, ['scripts/backup.mjs', '--data-dir', TMP_SRC, '--out-dir', backupDir, '--json', '--keep-days', '30']);
  check('deploy.keepDays', kept.status === 0 && /"prunedCount"/.test(kept.stdout), 'exit=' + kept.status + ' tail=' + kept.stdout.trim().split('\n').pop().slice(0, 200));
  const drill = run(process.execPath, ['scripts/backup-drill.mjs', '--out-dir', backupDir]);
  check('deploy.restoreDrill', drill.status === 0 && /DRILL PASS/.test(drill.stdout), 'exit=' + drill.status + ' ' + (drill.stdout + drill.stderr).trim().slice(-200));
} else {
  check('deploy.keepDays', false, '无备份 tar，未测');
  check('deploy.restoreDrill', false, '无备份 tar，未测');
}

// 8) systemd timer / drop-in 文件
for (const file of ['deploy/mozhu-backup.service', 'deploy/mozhu-backup.timer', 'deploy/logrotate/mozhu.conf', 'deploy/journald-mozhu.conf']) {
  check('deploy.file.' + path.basename(file), existsSync(path.join(PROJECT_ROOT, file)), rel(path.join(PROJECT_ROOT, file)));
}
if (process.platform === 'linux') {
  const verify = run('systemd-analyze', ['verify', 'deploy/mozhu.service', 'deploy/mozhu-backup.service', 'deploy/mozhu-backup.timer']);
  check('deploy.systemdVerify', verify.status === 0, (verify.stderr || verify.stdout).trim().slice(0, 300));
} else {
  checks.push({ id: 'deploy.systemdVerify', status: 'pending', detail: '非 Linux，跳过 systemd-analyze' });
}

// 9) Docker 冒烟（有镜像时执行；离线环境标 pending）
if (dockerVersion.status === 0 && hasImage) {
  // 容器冒烟：先后台起容器（保留镜像自己的 CMD = node server/index.mjs），
  // 再由宿主机轮询 /api/health。旧实现把 CMD 覆盖成 node -e "fetch(...)"，
  // 服务根本没启动，该检查永远 FAIL（伪失败），从未真正验证过镜像。
  const SMOKE_NAME = 'im-qa-smoke';
  const SMOKE_PORT = '18791';
  const SMOKE_PEPPER = 'qa-pepper-0123456789abcdef0123456789abcdef';
  run('docker', ['rm', '-f', SMOKE_NAME]);
  const started = run('docker', ['run', '-d', '--name', SMOKE_NAME, '-e', 'CLIENT_HASH_PEPPER=' + SMOKE_PEPPER, '-p', SMOKE_PORT + ':8790', 'ink-museum:2.1.1'], { timeout: 120000 });
  let healthy = false;
  let lastProbe = 'not-started';
  if (started.status === 0) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const probe = run(process.execPath, ['-e', `fetch('http://127.0.0.1:${SMOKE_PORT}/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))`], { timeout: 10000 });
      lastProbe = 'status=' + probe.status;
      if (probe.status === 0) {
        healthy = true;
        break;
      }
      run(process.execPath, ['-e', 'setTimeout(()=>{},1000)'], { timeout: 5000 });
    }
  } else {
    lastProbe = 'docker run failed: ' + (started.stderr || '').trim().slice(0, 160);
  }
  const logs = run('docker', ['logs', SMOKE_NAME]);
  await saveLog('docker-smoke.log', (logs.stdout || '') + '\n' + (logs.stderr || ''));
  run('docker', ['rm', '-f', SMOKE_NAME]);
  check('deploy.dockerSmoke', healthy, 'healthy=' + healthy + ' ' + lastProbe + ' ' + (logs.stdout || '').trim().split('\n')[0]);
} else {
  checks.push({ id: 'deploy.dockerSmoke', status: 'pending', detail: '无可用镜像/网络，未执行容器冒烟' });
}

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