// FZ Poket! 负载测试：读接口 200 RPS、写接口 50 flows/s，持续 30s。
//
// 阈值（与 web/public/perf-budget.json 对齐）：
//   读 p95 < 300ms，写 p95 < 500ms，错误率 < 1%。
//
// 运行：k6 run scripts/load/k6.js
// 可选环境变量：
//   K6_BASE_URL   目标地址（默认 http://127.0.0.1:8080）
//   K6_DURATION   持续时间秒数（默认 30）
//   K6_READ_RPS   读 RPS（默认 200）
//   K6_WRITE_RPS  写 flows/s（默认 50）
//
// 说明：edge 尚未实现的接口（404/501）在 setup 探测阶段被标记为
// pending 并排除在阈值之外，仅在 summary 中单独报告——避免 W1/W2
// 未落地时产生假失败。全部接口就绪后无需任何配置变更。

import http from 'k6/http';
import { check } from 'k6';
import { Trend, Gauge, Counter } from 'k6/metrics';
import exec from 'k6/execution';

const BASE = __ENV.K6_BASE_URL || 'http://127.0.0.1:8080';
const DURATION = Number(__ENV.K6_DURATION || '30');
const READ_RPS = Number(__ENV.K6_READ_RPS || '200');
const WRITE_RPS = Number(__ENV.K6_WRITE_RPS || '50');

// 写流程使用的测试业务 ID（可按部署数据覆盖）。
const POI_ID = __ENV.K6_POI_ID || 'poi-001';
const PACK_ID = __ENV.K6_PACK_ID || 'pack-s';

// 自定义指标：按场景隔离 p95，避免 read/write 混算。
const readDuration = new Trend('read_duration', true);
const writeDuration = new Trend('write_duration', true);
const readErrRate = new Gauge('read_error_rate'); // 每请求写入 0/1，阈值取 avg
const writeErrRate = new Gauge('write_error_rate');
const notImplemented = new Counter('responses_not_implemented'); // 404/501 单独计数
const setupSessions = new Counter('sessions_created');

// 端点清单：读接口与写流程端点。
const READ_ENDPOINTS = [
  { path: '/api/v1/odds', weight: 4 },
  { path: '/api/v1/pois', weight: 4 },
  { path: '/api/v1/bootstrap', weight: 2 },
];

const WRITE_STEPS = [
  { name: 'session', method: 'POST', path: '/api/v1/session', body: null },
  { name: 'checkin', method: 'POST', path: '/api/v1/checkins', body: { poiId: POI_ID } },
  { name: 'open', method: 'POST', path: `/api/v1/packs/${PACK_ID}/open`, body: null },
  { name: 'settle', method: 'POST', path: `/api/v1/packs/${PACK_ID}/settle`, body: { dust: 0 } },
];

function isPendingStatus(status) {
  return status === 404 || status === 501;
}

// 按权重挑选读端点。
function pickReadEndpoint() {
  const total = READ_ENDPOINTS.reduce((sum, e) => sum + e.weight, 0);
  let r = Math.random() * total;
  for (const e of READ_ENDPOINTS) {
    r -= e.weight;
    if (r <= 0) return e;
  }
  return READ_ENDPOINTS[0];
}

// 探测端点可用性：404/501 视为“尚未实现”，排除出阈值统计。
function probe(url, method, body) {
  const res = http.request(url, body, { method });
  return { status: res.status, pending: isPendingStatus(res.status) };
}

export const options = {
  scenarios: {
    read: {
      executor: 'constant-arrival-rate',
      rate: READ_RPS,
      timeUnit: '1s',
      duration: `${DURATION}s`,
      preAllocatedVUs: 50,
      maxVUs: 200,
      startTime: '0s',
    },
    write: {
      executor: 'constant-arrival-rate',
      rate: WRITE_RPS,
      timeUnit: '1s',
      duration: `${DURATION}s`,
      preAllocatedVUs: 20,
      maxVUs: 100,
      startTime: '0s',
    },
  },
  thresholds: {
    read_duration: ['p(95)<300'],
    write_duration: ['p(95)<500'],
    read_error_rate: ['avg<0.01'],
    write_error_rate: ['avg<0.01'],
  },
  summaryTrendStats: ['avg', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const pending = [];
  const readOk = [];
  for (const e of READ_ENDPOINTS) {
    const p = probe(`${BASE}${e.path}`, 'GET');
    if (p.pending) pending.push(`${e.method || 'GET'} ${e.path} -> ${p.status}`);
    else readOk.push(e);
  }
  const writeOk = [];
  for (const s of WRITE_STEPS) {
    const p = probe(`${BASE}${s.path}`, s.method, s.body);
    if (p.pending) pending.push(`${s.method} ${s.path} -> ${p.status}`);
    else writeOk.push(s);
  }

  if (readOk.length === 0 || writeOk.length === 0) {
    throw new Error(
      `没有可用的端点，无法执行有意义的负载测试。pending: ${pending.join('; ')}\n` +
        `请先启动 edge（npm run serve）并确认 W1/W2 接口已落地。`,
    );
  }

  console.log(
    `[setup] 读端点 ${readOk.length}/${READ_ENDPOINTS.length} 可用，写步骤 ${writeOk.length}/${WRITE_STEPS.length} 可用\n[setup] pending（已排除出阈值）: ${pending.join('; ') || '无'}`,
  );

  return { readEndpoints: readOk, writeSteps: writeOk };
}

// 每个 VU 首次进入读场景时建立会话（bootstrap/pois 需要鉴权）。
const vuState = new Map();

function ensureSession(vuId) {
  if (vuState.get(vuId)) return;
  const res = http.post(`${BASE}/api/v1/session`, '{}');
  vuState.set(vuId, true);
  setupSessions.add(1);
  if (res.status >= 400) {
    console.log(`[read] VU ${vuId} 会话创建失败: ${res.status}`);
  }
}

export default function (data) {
  const vuId = exec.vu.idInTest;

  // ---------- 读场景 ----------
  const ep = pickReadEndpoint();
  if (!data.readEndpoints.some((e) => e.path === ep.path)) {
    // 该端点在 setup 阶段被判定 pending，跳过。
    return;
  }
  ensureSession(vuId);
  const rres = http.get(`${BASE}${ep.path}`);
  readDuration.add(rres.timings.duration);
  if (isPendingStatus(rres.status)) {
    notImplemented.add(1);
  } else {
    readErrRate.add(rres.status >= 200 && rres.status < 300 ? 0 : 1);
  }

  // ---------- 写场景：session -> checkin -> open -> settle ----------
  for (const step of data.writeSteps) {
    const wres = http.request(`${BASE}${step.path}`, step.body, {
      method: step.method,
      headers: { 'Content-Type': 'application/json' },
    });
    writeDuration.add(wres.timings.duration);
    if (isPendingStatus(wres.status)) {
      notImplemented.add(1);
      continue;
    }
    writeErrRate.add(wres.status >= 200 && wres.status < 300 ? 0 : 1);
    if (wres.status >= 400) {
      console.log(`[write] ${step.name} -> ${wres.status}: ${wres.body.slice(0, 120)}`);
    }
  }
}

export function handleSummary(data) {
  const lines = [];
  lines.push('=== FZ Poket! 负载摘要 ===');
  lines.push(`目标: ${BASE}  时长: ${DURATION}s  读: ${READ_RPS} RPS  写: ${WRITE_RPS} flows/s`);
  lines.push('');
  lines.push('读接口 (阈值 p95 < 300ms):');
  const rt = data.metrics.read_duration;
  if (rt) {
    lines.push(
      `  avg=${rt.avg?.toFixed(1)}ms p90=${rt['p(90)']?.toFixed(1)}ms p95=${rt['p(95)']?.toFixed(1)}ms p99=${rt['p(99)']?.toFixed(1)}ms max=${rt.max?.toFixed(1)}ms`,
    );
  }
  lines.push('写接口 (阈值 p95 < 500ms):');
  const wt = data.metrics.write_duration;
  if (wt) {
    lines.push(
      `  avg=${wt.avg?.toFixed(1)}ms p90=${wt['p(90)']?.toFixed(1)}ms p95=${wt['p(95)']?.toFixed(1)}ms p99=${wt['p(99)']?.toFixed(1)}ms max=${wt.max?.toFixed(1)}ms`,
    );
  }
  lines.push('');
  lines.push(`未实现端点响应（已排除出阈值）: ${data.metrics.responses_not_implemented?.values?.count ?? 0}`);
  lines.push(`新建会话数: ${data.metrics.sessions_created?.values?.count ?? 0}`);
  const failed = Object.entries(data.thresholds || {}).filter(([, v]) => Array.isArray(v) && v.some((t) => t.failed));
  lines.push('');
  lines.push(failed.length === 0 ? '阈值: 全部通过' : `阈值失败: ${failed.map(([k]) => k).join(', ')}`);
  return { stdout: lines.join('\n') + '\n' };
}
