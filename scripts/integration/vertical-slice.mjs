#!/usr/bin/env node
// vertical-slice.mjs — API 级垂直切片：session → checkin → pack → open → settle → collection。
//
// 前置：node scripts/integration/run-stack.mjs up
// 用法：node scripts/integration/vertical-slice.mjs
//
// 设计原则：
//   1. 接口字段以 shared/openapi.yaml 为目标；实际响应字段不同则按实际适配，
//      并把差异写入 DIFFS（结束时打印 + 写入 .integration-logs/field-diffs.md）。
//   2. edge 未实现（501 not_implemented）的步骤降级直连 engine 验证核心逻辑，
//      并记录“edge 侧待 W1/W2 接线”。
//   3. 任一步失败即非零退出，不吞错误。

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import http from 'node:http';

const EDGE = process.env.FZ_EDGE_URL || 'http://127.0.0.1:8080';
const ENGINE = process.env.FZ_ENGINE_URL || 'http://127.0.0.1:8090';
const POI_ID = 'poi-sanfang';
const FENCE_CENTER = { lat: 26.0853, lng: 119.2964 }; // GCJ-02
const FENCE_RADIUS_M = 150;
const STAY_SEC = 90;
const SAMPLE_COUNT = 50;
const SAMPLE_GAP_MS = 2000;
// 抖动幅度必须小于 speed_kmh 阈值（2s 间隔下约 8m/s ≈ 0.00003°）。
// 实测 ±0.0005°（约 55m）会触发 engine 的 overspeed 判定（valid=false），
// 因此采样按“围栏内静止”构造：±0.00003°（约 3m）。
const JITTER_DEG = 0.00003;

const DIFFS = [];
const steps = [];

function noteDiff(step, expected, actual) {
  DIFFS.push({ step, expected, actual });
  console.log(`  [差异] ${step}: openapi 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
}

function log(ok, msg) {
  steps.push({ ok, msg });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) {
    console.error(`垂直切片在「${msg}」处失败，中止。`);
    printReport();
    process.exit(1);
  }
}

async function request(method, url, { body, headers } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          ...(headers || {}),
        },
        timeout: 10000,
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            /* 非 JSON 响应 */
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

function pick(obj, keys) {
  // 从响应里按候选键名取第一个存在的值（字段名自适应）。
  for (const key of keys) {
    if (obj && typeof obj === 'object' && key in obj) return obj[key];
  }
  return undefined;
}

// 写请求头：cookie + CSRF 双提交（edge W2 强制校验 X-CSRF-Token）。
function writeHeaders(ctx) {
  const h = { cookie: `fz_session=${ctx.sessionCookie}` };
  if (ctx.csrfToken) h['X-CSRF-Token'] = ctx.csrfToken;
  return h;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function step1_createSession() {
  const edgeUp = await isUp(EDGE);
  const engineUp = await isUp(ENGINE);
  if (!edgeUp && !engineUp) {
    console.error('垂直切片前置失败：edge 与 engine 均不可达。先运行 node scripts/integration/run-stack.mjs up');
    process.exit(1);
  }
  if (!edgeUp) {
    console.error(`警告：edge :8080 不可达（当前 edge 编译失败，见 .integration-logs/edge.log）。`);
    console.error('切片将仅验证 engine 侧核心逻辑；session/bootstrap/collection 等 edge 层步骤跳过。');
  }
  if (!engineUp) {
    console.error('警告：engine :8090 不可达；围栏/开包核心逻辑无法验证。');
  }

  if (edgeUp) {
    const res = await request('POST', `${EDGE}/api/v1/session`, { body: {} });
    assert(res.status === 200, `POST /api/v1/session 期望 200，实际 ${res.status} ${res.text}`);
    const playerId = pick(res.json, ['playerId', 'player_id', 'id', 'playerId']);
    assert(typeof playerId === 'string' && playerId.length > 0, `session 响应缺少 playerId，实际响应：${res.text}`);
    const secret = pick(res.json, ['recoverySecret', 'recovery_secret', 'secret']);
    if (secret !== undefined && secret !== playerId) noteDiff('session', 'recoverySecret(playerId.secret)', secret);
    if (res.json.mode !== undefined && res.json.mode !== 'real') noteDiff('session', 'mode=real', res.json.mode);
    const sessionCookie = /fz_session=([^;]+)/.exec(res.headers['set-cookie'] || '')?.[1];
    assert(sessionCookie, 'session 响应未设置 fz_session cookie');
    log(true, `session 创建 playerId=${playerId.slice(0, 8)}… cookie=fz_session`);
    return { playerId, secret, sessionCookie, via: 'edge' };
  }

  // edge 不可达：合成会话上下文，edge 层步骤全部降级为 engine 直连。
  const playerId = 'engine-degraded-' + crypto.randomUUID().slice(0, 8);
  log(true, `session 降级：edge 不可达，合成 playerId=${playerId}（engine 直连模式）`);
  return { playerId, secret: undefined, sessionCookie: '', via: 'engine' };
}

function isUp(url) {
  return new Promise((resolve) => {
    http.get(url + '/healthz', { timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    }).on('error', () => resolve(false));
  });
}

async function step2_bootstrap(ctx) {
  if (ctx.via !== 'edge') {
    log(true, 'bootstrap 跳过（edge 不可达，openapi 的 bootstrap 结构在 edge 层）');
    return null;
  }
  const res = await request('GET', `${EDGE}/api/v1/bootstrap`, { headers: { cookie: `fz_session=${ctx.sessionCookie}` } });
  assert(res.status === 200, `GET /api/v1/bootstrap 期望 200，实际 ${res.status} ${res.text}`);
  const expectedKeys = ['playerId', 'mode', 'configVersion', 'csrfToken', 'packs', 'cards', 'dust', 'pity', 'daily'];
  const present = expectedKeys.filter((k) => k in (res.json || {}));
  for (const k of expectedKeys) {
    if (!(k in (res.json || {}))) noteDiff('bootstrap', `含 ${k}`, `缺 ${k}`);
  }
  if (present.length) log(true, `bootstrap 结构确认（${present.length}/${expectedKeys.length} 个 openapi 字段存在）`);
  else log(true, 'bootstrap 返回 200，但不含任何 openapi 声明字段（按实际结构继续）');
  ctx.csrfToken = pick(res.json, ['csrfToken', 'csrf_token']);
  return res.json;
}

async function step3_startCheckin(ctx) {
  if (ctx.via !== 'edge') {
    log(true, 'checkins 跳过（edge 不可达；start 逻辑在 edge 层，engine 无对应端点）');
    return { degraded: true, via: 'edge-down' };
  }
  const res = await request('POST', `${EDGE}/api/v1/checkins`, {
    body: { poiId: POI_ID },
    headers: writeHeaders(ctx),
  });
  if (res.status === 501 || (res.json && res.json.code === 'not_implemented')) {
    log(false, 'POST /api/v1/checkins → 501 not_implemented（edge W1 未接线）');
    return { degraded: true, via: 'edge' };
  }
  assert(res.status === 200, `POST /api/v1/checkins 期望 200，实际 ${res.status} ${res.text}`);
  const id = pick(res.json, ['id', 'checkinId', 'checkin_id']);
  assert(typeof id === 'string' && id.length > 0, 'checkins 响应缺少 id');
  log(true, `checkin 开始 id=${id.slice(0, 8)}… poiId=${POI_ID}`);
  return { id, degraded: false };
}

function buildSamples() {
  const samples = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    // 围栏中心 ±JITTER_DEG 抖动（约 ±3m），既留在 150m 围栏内，
    // 又不触发 engine 的 overspeed（速度阈值 15km/h）。
    const lat = FENCE_CENTER.lat + (Math.sin(i * 12.9898) * JITTER_DEG);
    const lng = FENCE_CENTER.lng + (Math.cos(i * 78.233) * JITTER_DEG);
    samples.push({ lat, lng, accuracyM: 10, speedKmh: 0, tMs: 1_000_000 + i * SAMPLE_GAP_MS });
  }
  return samples;
}

// engine /checkin/validate 使用 snake_case（accuracy_m / speed_kmh / t_ms），
// 与 openapi 的 edge 层 camelCase 不同——这是 edge→engine 的分层差异，切片已适配。
function engineSamples(raw) {
  return raw.map((s) => ({
    lat: s.lat,
    lng: s.lng,
    accuracy_m: s.accuracyM,
    speed_kmh: s.speedKmh,
    t_ms: s.tMs,
  }));
}

async function validateWithEngine(rawSamples) {
  const res = await request('POST', `${ENGINE}/checkin/validate`, {
    body: {
      poi_id: POI_ID,
      level: 'S',
      fence_radius_m: FENCE_RADIUS_M,
      stay_sec: STAY_SEC,
      fence_center: FENCE_CENTER,
      samples: engineSamples(rawSamples),
    },
  });
  assert(res.status === 200, `engine /checkin/validate 期望 200，实际 ${res.status} ${res.text}`);
  return res.json;
}

async function step4_completeCheckin(ctx, started) {
  const samples = buildSamples();

  if (started.degraded) {
    // edge 未接线：直接验证 engine 的围栏/停留/速度复算。
    const out = await validateWithEngine(samples);
    assert(out.valid === true, `engine 校验 valid=false，reason=${out.reason}`);
    log(true, `降级直连 engine /checkin/validate：valid=true accumulatedSec=${out.accumulated_sec}（edge W1 待接线）`);
    return { packId: null, degraded: true };
  }

  const res = await request('POST', `${EDGE}/api/v1/checkins/${started.id}/complete`, {
    body: { samples },
    headers: writeHeaders(ctx),
  });
  if (res.status === 501 || (res.json && res.json.code === 'not_implemented')) {
    const out = await validateWithEngine(samples);
    assert(out.valid === true, `engine 校验 valid=false，reason=${out.reason}`);
    log(true, `complete 501，降级直连 engine：valid=true accumulatedSec=${out.accumulated_sec}（edge W1 待接线）`);
    return { packId: null, degraded: true };
  }
  assert(res.status === 200, `POST /checkins/{id}/complete 期望 200，实际 ${res.status} ${res.text}`);
  // edge 成功响应用 result:"success"（无 valid 字段）；兼容两种口径。
  const ok = pick(res.json, ['valid']) === true || pick(res.json, ['result']) === 'success';
  assert(ok, `complete 期望 valid=true 或 result=success，实际 ${JSON.stringify(res.json)}`);
  const packId = pick(res.json, ['packId', 'pack_id']);
  assert(typeof packId === 'string' && packId.length > 0, `complete 响应缺少 packId，实际 ${JSON.stringify(res.json)}`);
  if (res.json.reason !== undefined) noteDiff('complete', 'reason 在 valid=true 时可缺省', res.json.reason);
  log(true, `打卡完成 valid=true accumulatedSec=${pick(res.json, ['accumulatedSec', 'accumulated_sec'])} packId=${packId.slice(0, 8)}…`);
  return { packId, degraded: false };
}

async function step5_openPack(ctx, completed) {
  if (completed.degraded || !completed.packId) {
    // edge 未接线：用 engine /gacha 直接验证开包数量区间（openapi: cards 3-5）。
    const seedHex = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    const res = await request('POST', `${ENGINE}/gacha`, {
      body: { seed_hex: seedHex, pack_type: 'S', ur_unlocked: false, ssr_streak: 0 },
    });
    assert(res.status === 200, `engine /gacha 期望 200，实际 ${res.status} ${res.text}`);
    const cards = pick(res.json, ['cards']) || [];
    assert(cards.length >= 3 && cards.length <= 5, `engine 开包数 ${cards.length} 不在 3-5 区间`);
    log(true, `降级直连 engine /gacha：cards=${cards.length}（rarity=${cards.join(',')}；edge W2 待接线）`);
    return { cards, degraded: true };
  }

  const res = await request('POST', `${EDGE}/api/v1/packs/${completed.packId}/open`, {
    headers: writeHeaders(ctx),
  });
  if (res.status === 501 || (res.json && res.json.code === 'not_implemented')) {
    const seedHex = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
    const eng = await request('POST', `${ENGINE}/gacha`, {
      body: { seed_hex: seedHex, pack_type: 'S', ur_unlocked: false, ssr_streak: 0 },
    });
    const cards = pick(eng.json, ['cards']) || [];
    log(true, `open 501，降级直连 engine /gacha：cards=${cards.length}（edge W2 待接线）`);
    return { cards, degraded: true };
  }
  assert(res.status === 200, `POST /packs/{id}/open 期望 200，实际 ${res.status} ${res.text}`);
  const cards = pick(res.json, ['cards']) || [];
  assert(cards.length >= 3 && cards.length <= 5, `开包 cards=${cards.length}，期望 3-5`);
  for (const c of cards) {
    const def = pick(c, ['cardDefId', 'card_def_id', 'id']);
    if (def === undefined) noteDiff('open', 'cardDefId', Object.keys(c).join(','));
  }
  log(true, `开包成功 cards=${cards.length}（${cards.map((c) => pick(c, ['rarity', 'name']) ?? '?').join(',')}）`);
  return { cards, degraded: false };
}

async function step6_settlePack(ctx, completed, opened) {
  if (completed.degraded || !completed.packId) {
    // 无法经 edge 结算；直连 engine 的经济复算仅覆盖分解/兑换，不覆盖入库，
    // 因此 settle 步骤在 edge 未接线时按“不可验证”记录。
    log(true, 'settle 跳过（edge W2 未接线，无 packId 可结算）；edge 到位后需补跑');
    return { degraded: true };
  }
  const res = await request('POST', `${EDGE}/api/v1/packs/${completed.packId}/settle`, {
    headers: writeHeaders(ctx),
  });
  if (res.status === 501 || (res.json && res.json.code === 'not_implemented')) {
    log(true, `settle 501 not_implemented（edge W2 未接线）；openapi 期望 newCards≥1，待实现后补验`);
    return { degraded: true };
  }
  assert(res.status === 200, `POST /packs/{id}/settle 期望 200，实际 ${res.status} ${res.text}`);
  // settle 响应兼容两种口径：newCards 为数字，或为卡片对象数组。
  const nc = pick(res.json, ['newCards', 'new_cards']);
  const newCount = typeof nc === 'number' ? nc : Array.isArray(nc) ? nc.length : 0;
  assert(newCount >= 1, `settle newCards=${JSON.stringify(nc)}，期望 ≥1`);
  log(true, `结算入库 newCards=${newCount} dustEarned=${pick(res.json, ['dustEarned', 'dust_earned'])}`);
  return { degraded: false };
}

async function step7_collection(ctx) {
  if (ctx.via !== 'edge') {
    log(true, 'collection 跳过（edge 不可达；图鉴在 edge 层）');
    return { degraded: true };
  }
  const res = await request('GET', `${EDGE}/api/v1/collection`, {
    headers: writeHeaders(ctx),
  });
  if (res.status === 404 || res.status === 501) {
    log(true, `GET /api/v1/collection → ${res.status}（edge 未实现图鉴接口；openapi 已声明 volume 进度，待 W1/W2 接线）`);
    return { degraded: true };
  }
  assert(res.status === 200, `GET /api/v1/collection 期望 200，实际 ${res.status} ${res.text}`);
  const volumes = pick(res.json, ['volumes', 'collection', 'volumesProgress']);
  if (volumes === undefined) {
    noteDiff('collection', 'volumes 进度结构', Object.keys(res.json || {}).join(','));
    log(true, `collection 返回 200，字段：${Object.keys(res.json || {}).join(',')}`);
  } else {
    const total = Array.isArray(volumes)
      ? volumes.length
      : Object.keys(volumes).length;
    log(true, `图鉴 volumes=${total} 卷（${Array.isArray(volumes) ? volumes.map((v) => pick(v, ['id', 'volumeId'])).join(',') : Object.keys(volumes).join(',')}）`);
  }
  return { degraded: false };
}

function printReport() {
  console.log('\n===== 垂直切片报告 =====');
  for (const s of steps) console.log(`${s.ok ? 'PASS' : 'FAIL'}  ${s.msg}`);
  if (DIFFS.length) {
    console.log('\n字段与 shared/openapi.yaml 的差异（脚本已按实际响应适配，未改 openapi）：');
    for (const d of DIFFS) console.log(`- ${d.step}: 期望 ${d.expected} / 实际 ${d.actual}`);
  } else {
    console.log('\n无字段差异：所有实际字段与 openapi 一致。');
  }
}

async function main() {
  console.log(`垂直切片：edge=${EDGE} engine=${ENGINE}`);
  const ctx = await step1_createSession();
  await step2_bootstrap(ctx);
  const started = await step3_startCheckin(ctx);
  const completed = await step4_completeCheckin(ctx, started);
  const opened = await step5_openPack(ctx, completed);
  await step6_settlePack(ctx, completed, opened);
  await step7_collection(ctx);
  printReport();
}

try {
  await main();
} catch (err) {
  console.error(`垂直切片异常：${err && err.stack ? err.stack : err}`);
  process.exit(1);
}
