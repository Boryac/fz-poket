#!/usr/bin/env node
// run-stack.mjs — 一键起停 FZ Poket! 全栈（engine :8090 + edge :8080）。
//
// 用法：
//   node scripts/integration/run-stack.mjs up       启动全栈并等健康
//   node scripts/integration/run-stack.mjs down      SIGTERM 全部进程并清理临时 db
//   node scripts/integration/run-stack.mjs status   探测两服务健康状态
//
// 可选环境变量：
//   FZ_INTEGRATION_READY_TIMEOUT_MS  健康等待超时（默认 30000）
//   FZ_INTEGRATION_LOG_DIR           日志目录（默认 <repo>/.integration-logs）
//
// Windows 说明：child.kill('SIGTERM') 在 win32 上等价于 TerminateProcess，
// Go 的 signal.Notify(SIGTERM) 收不到，因此 down 是强杀；edge 用 SQLite WAL，
// 强杀后 down 会连带删除 fz.db / fz.db-wal / fz.db-shm。

import { spawn, exec } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const here = fileURLToPath(import.meta.url);
const ROOT = join(here.slice(0, Math.max(here.lastIndexOf('/'), here.lastIndexOf('\\'))), '..', '..');const LOG_DIR = process.env.FZ_INTEGRATION_LOG_DIR || join(ROOT, '.integration-logs');
const ENGINE_URL = 'http://127.0.0.1:8090';
const EDGE_URL = 'http://127.0.0.1:8080';
const READY_TIMEOUT_MS = Number(process.env.FZ_INTEGRATION_READY_TIMEOUT_MS || 30000);
const PID_FILE = join(LOG_DIR, 'pids.json');

function log(...args) {
  console.log(`[run-stack] ${args.join(' ')}`);
}

function fail(...args) {
  console.error(`[run-stack] ${args.join(' ')}`);
  process.exit(1);
}

function dirOf(p) {
  const parts = p.split('/');
  parts.pop();
  return parts.join('/');
}

async function waitForHealth(url, label, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  const last = [];
  while (Date.now() < deadline) {
    try {
      const body = await httpGet(url);
      if (body) {
        log(`${label} healthy (${url})`);
        return true;
      }
    } catch (err) {
      last.push(String(err && err.code ? `${err.code}` : err));
    }
    await sleep(500);
  }
  fail(`${label} 未在 ${timeoutMs}ms 内就绪：${last.slice(-3).join(' | ')}（日志：${label === 'engine' ? 'engine.log' : 'edge.log'}）`);
  return false;
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 2000 }, (res) => {
      let ok = false;
      res.on('data', () => {});
      res.on('end', () => {
        if (res.statusCode === 200) ok = true;
        resolve(ok ? {} : null);
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}

async function httpGetText(url) {
  return new Promise((resolve, reject) => {
    http.get(url, { timeout: 2000 }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, text }));
    }).on('error', reject);
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function spawnService(name, cmd, args, opts) {
  const out = join(LOG_DIR, `${name}.log`);
  const child = spawn(cmd, args, {
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const logStream = createWriteStream(out, { flags: 'a' });
  child.stdout.pipe(logStream);
  child.stderr.pipe(logStream);
  log(`${name} 启动：cwd=${opts.cwd} cmd=${cmd} ${args.join(' ')}`);
  return child;
}

function portOwners(port) {
  // 返回监听 port 的 PID 列表（win32 用 netstat，posix 用 ss/lsof）。
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32';
    const cmd = isWin
      ? `netstat -ano -p tcp | findstr /R /C:":${port} " | findstr LISTENING`
      : `ss -ltnp 2>/dev/null | grep ":${port} "`;
    exec(cmd, { windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      const pids = new Set();
      for (const line of stdout.split(/\r?\n/)) {
        const m = line.match(/(\d+)\s*$/);
        if (m) pids.add(m[1]);
      }
      resolve([...pids]);
    });
  });
}

async function killPort(port, label) {
  const pids = await portOwners(port);
  for (const pid of pids) {
    log(`清理端口 ${port} 上的残留进程 pid=${pid}（${label}）`);
    try {
      process.kill(Number(pid), 'SIGTERM');
    } catch {
      /* 已退出 */
    }
  }
  if (pids.length === 0) log(`端口 ${port} 无残留监听进程（${label}）`);
  await sleep(800);
}

function savePids(state) {
  mkdirSync(LOG_DIR, { recursive: true });
  writeFileSync(PID_FILE, JSON.stringify(state, null, 2));
}

function readPids() {
  try {
    return JSON.parse(readFileSync(PID_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function removeTempDb() {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const p = join(LOG_DIR, `fz.db${suffix}`);
    if (existsSync(p)) {
      try {
        rmSync(p);
        log(`已删除临时 db ${p}`);
      } catch (err) {
        fail(`删除临时 db ${p} 失败：${err.message}`);
      }
    }
  }
}

async function up() {
  if (existsSync(PID_FILE)) {
    const state = readPids();
    if (state && (await probe(state))) {
      fail('栈已在运行（pids.json 存在且健康）。先 down 再 up。');
    }
    log('发现陈旧 pids.json，丢弃后重新启动');
    rmSync(PID_FILE);
  }

  mkdirSync(LOG_DIR, { recursive: true });
  removeTempDb();

  // engine：Rust，无状态，端口 8090。
  const engine = spawnService('engine', 'cargo', ['run', '-p', 'fz-service'], {
    cwd: join(ROOT, 'engine'),
    env: {},
  });

  // edge：Go，端口 8080，db 指向临时路径。
  // cwd 必须是 edge/（go.mod 所在），因此 -db / -web 传绝对路径。
  // main.go 当前用 -engine flag 而非 ENGINE_URL env；两者都传以兼容后续改动。
  const webDir = existsSync(join(ROOT, 'web', 'dist')) ? join(ROOT, 'web', 'dist') : '';
  const edge = spawnService('edge', 'go', [
    'run', './cmd/fzd',
    '-db', join(LOG_DIR, 'fz.db'),
    '-web', webDir,
    '-engine', ENGINE_URL,
  ], {
    cwd: join(ROOT, 'edge'),
    env: { ENGINE_URL },
  });

  const state = { engine: engine.pid, edge: edge.pid, startedAt: new Date().toISOString() };
  savePids(state);

  process.on('exit', () => {
    for (const [name, pid] of Object.entries(state)) {
      if (typeof pid === 'number') {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          /* 已退出 */
        }
      }
    }
  });

  await waitForHealth(`${ENGINE_URL}/healthz`, 'engine', READY_TIMEOUT_MS);
  await waitForHealth(`${EDGE_URL}/healthz`, 'edge', READY_TIMEOUT_MS);

  log('全栈就绪：engine=8090 edge=8080');
  log(`日志：${join(LOG_DIR, 'engine.log')}、${join(LOG_DIR, 'edge.log')}`);
  log(`停止：node scripts/integration/run-stack.mjs down`);
}

async function probe(state) {
  const engineOk = await isHealthy(`${ENGINE_URL}/healthz`);
  const edgeOk = await isHealthy(`${EDGE_URL}/healthz`);
  return engineOk && edgeOk;
}

function isHealthy(url) {
  return new Promise((resolve) => {
    httpGet(url)
      .then(() => resolve(true))
      .catch(() => resolve(false));
  });
}

async function down() {
  const state = readPids();
  if (state) {
    for (const [name, pid] of Object.entries(state)) {
      if (typeof pid !== 'number') continue;
      try {
        log(`SIGTERM ${name} pid=${pid}`);
        process.kill(pid, 'SIGTERM');
      } catch {
        log(`${name} pid=${pid} 已退出`);
      }
    }
    await sleep(1500);
  }

  // go run / cargo run 是包装进程：直接 kill 包装进程不一定带走真正的服务进程，
  // 按端口兜底清理。
  await killPort(8090, 'engine');
  await killPort(8080, 'edge');

  removeTempDb();
  if (existsSync(PID_FILE)) rmSync(PID_FILE);
  log('栈已停止，临时 db 已清理');
}

async function status() {
  const engineRes = await httpGetText(`${ENGINE_URL}/healthz`).catch(() => null);
  const edgeRes = await httpGetText(`${EDGE_URL}/healthz`).catch(() => null);
  const engineOk = engineRes && engineRes.status === 200;
  const edgeOk = edgeRes && edgeRes.status === 200;
  console.log(`engine :8090  ${engineOk ? 'ok' : 'down'}${engineRes ? ` (HTTP ${engineRes.status})` : ''}`);
  console.log(`edge   :8080  ${edgeOk ? 'ok' : 'down'}${edgeRes ? ` (HTTP ${edgeRes.status})` : ''}`);
  const state = readPids();
  if (state) console.log(`pids.json: engine=${state.engine} edge=${state.edge}`);
  process.exit(engineOk && edgeOk ? 0 : 1);
}

const cmd = process.argv[2];
try {
  if (cmd === 'up') await up();
  else if (cmd === 'down') await down();
  else if (cmd === 'status') await status();
  else {
    console.error('用法：node scripts/integration/run-stack.mjs up|down|status');
    process.exit(2);
  }
} catch (err) {
  fail(err && err.stack ? err.stack : String(err));
}
