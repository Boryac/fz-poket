#!/usr/bin/env node
// serve-lan.mjs — 无 Docker 的局域网预览：构建产物直接跑 fz-engine + fzd。
//
// 用法：
//   npm run lan            构建缺失产物后启动（默认 :8080）
//   npm run lan -- --build 强制重新构建 web/engine/edge
//   npm run lan -- --https 启动 HTTPS（默认 :8443，手机真机定位测试用；首次需接受自签名证书）
//
// 数据持久化在 data/fz.db；日志在 .lan-logs/；Ctrl+C 同时停止 engine 与 edge 两个进程。

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import http from 'node:http';
import https from 'node:https';

const ROOT = join(import.meta.dirname, '..');
const forceBuild = process.argv.includes('--build');
const useHttps = process.argv.includes('--https') || process.env.FZ_LAN_HTTPS === '1';
const PORT = Number(process.env.FZ_LAN_PORT || (useHttps ? 8443 : 8080));
const ENGINE_PORT = Number(process.env.FZ_LAN_ENGINE_PORT || 8090);
const BIN_DIR = join(ROOT, '.lan-bin');
const LOG_DIR = join(ROOT, '.lan-logs');
const DATA_DIR = join(ROOT, 'data');
const CERT_DIR = join(ROOT, '.lan-certs');
const CERT_FILE = join(CERT_DIR, 'cert.pem');
const KEY_FILE = join(CERT_DIR, 'key.pem');
const EXE = process.platform === 'win32' ? '.exe' : '';
const ENGINE_BIN = join(ROOT, 'engine', 'target', 'release', `fz-engine${EXE}`);
const EDGE_BIN = join(BIN_DIR, `fzd${EXE}`);

function log(...args) {
  console.log(`[lan] ${args.join(' ')}`);
}

function run(cmd, args, cwd) {
  log(`构建：${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
}

function lanAddresses() {
  const ips = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (entry.address.startsWith('198.18.') || entry.address.startsWith('169.254.')) continue;
      ips.push(entry.address);
    }
  }
  return ips;
}

function ensureCertificate() {
  if (existsSync(CERT_FILE) && existsSync(KEY_FILE)) return;
  mkdirSync(CERT_DIR, { recursive: true });
  const sans = ['DNS:localhost', 'IP:127.0.0.1', ...lanAddresses().map((ip) => `IP:${ip}`)].join(',');
  execFileSync(
    'openssl',
    [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', KEY_FILE, '-out', CERT_FILE,
      '-days', '3650', '-subj', '/CN=FZPoketLAN',
      '-addext', `subjectAltName=${sans}`,
    ],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );
  log(`自签名证书已生成：${CERT_FILE}`);
}

function ensureBuild() {
  mkdirSync(BIN_DIR, { recursive: true });
  mkdirSync(LOG_DIR, { recursive: true });
  mkdirSync(DATA_DIR, { recursive: true });

  if (forceBuild || !existsSync(join(ROOT, 'web', 'dist', 'index.html'))) {
    run('npm', ['run', 'build'], ROOT);
  }
  if (forceBuild || !existsSync(ENGINE_BIN)) {
    run('cargo', ['build', '--release', '-p', 'fz-service', '-p', 'fz-asset'], join(ROOT, 'engine'));
  }
  if (forceBuild || !existsSync(EDGE_BIN)) {
    run('go', ['build', '-o', EDGE_BIN, './cmd/fzd'], join(ROOT, 'edge'));
  }
  if (forceBuild || !existsSync(join(ROOT, 'caizong', 'dist', 'index.html'))) {
    run('npm', ['--workspace', 'caizong', 'run', 'build'], ROOT);
  }
}

function httpGet(url) {
  const client = url.startsWith('https://') ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.get(url, { timeout: 2000, rejectUnauthorized: false }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode === 200));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}

async function waitHealth(url, label, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (await httpGet(url)) {
        log(`${label} 就绪 (${url})`);
        return;
      }
    } catch {
      /* retry */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${label} 未在 ${timeoutMs}ms 内就绪，请查看 .lan-logs/${label}.log`);
}

function spawnService(name, bin, args, env) {
  const out = createWriteStream(join(LOG_DIR, `${name}.log`), { flags: 'a' });
  const child = spawn(bin, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.pipe(out);
  child.stderr.pipe(out);
  log(`${name} 启动 pid=${child.pid}`);
  return child;
}

function lanUrls() {
  const urls = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      // Skip benchmark/VPN and link-local addresses that phones cannot reach.
      if (entry.address.startsWith('198.18.') || entry.address.startsWith('169.254.')) continue;
      urls.push(`${useHttps ? 'https' : 'http'}://${entry.address}:${PORT}`);
    }
  }
  return urls;
}

async function main() {
  ensureBuild();
  if (useHttps) ensureCertificate();

  const engine = spawnService('engine', ENGINE_BIN, [], {
    FZ_ENGINE_ADDR: `127.0.0.1:${ENGINE_PORT}`,
  });
  const edge = spawnService('edge', EDGE_BIN, [], {
    FZ_ADDR: `0.0.0.0:${PORT}`,
    FZ_DB: join(DATA_DIR, 'fz.db'),
    FZ_WEB: join(ROOT, 'web', 'dist'),
    FZ_ENGINE: `http://127.0.0.1:${ENGINE_PORT}`,
    CZ_WEB: join(ROOT, 'caizong', 'dist'),
    ...(useHttps ? { FZ_TLS_CERT: CERT_FILE, FZ_TLS_KEY: KEY_FILE } : {}),
  });

  const children = [engine, edge];
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
      try {
        child.kill('SIGTERM');
      } catch {
        /* already exited */
      }
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('exit', () => {
    for (const child of children) {
      try {
        child.kill('SIGTERM');
      } catch {
        /* already exited */
      }
    }
  });

  await waitHealth(`http://127.0.0.1:${ENGINE_PORT}/healthz`, 'engine');
  await waitHealth(`${useHttps ? 'https' : 'http'}://127.0.0.1:${PORT}/readyz`, 'edge');

  log('局域网服务已启动（Ctrl+C 停止）');
  log('菜总出门：同源 /caizong/（主程序附属模块）');
  log(`本机：${useHttps ? 'https' : 'http'}://localhost:${PORT}`);
  for (const url of lanUrls()) log(`局域网：${url}`);
  if (useHttps) log('手机首次访问需在浏览器中接受自签名证书警告，随后可获取真实 GPS 授权');
  log(`数据：${join(DATA_DIR, 'fz.db')}`);
}

main().catch((err) => {
  console.error(`[lan] ${err.stack || err}`);
  process.exit(1);
});
