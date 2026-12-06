// seed-full-collection.mjs — 生成一个「全收集 + 大量卡包」的测试号。
//
// 通过 HTTP 创建玩家 + 账号，再直写 SQLite（data/fz.db）：
//   - 为每个可收集卡面插入 user_cards（is_new=1, settled=1）→ 图鉴全收集
//   - 批量插入大量卡包（1/3 未开封、2/3 已开已结算）→ 开包页有内容
//   - 给每个点位补 dust，让「坊巷尘」有余额
//   - 商店道具、每日计数、pity 计数一并补齐
//
// 可重复运行：同用户名复用已有玩家，不会重复造号。
//
// 用法：
//   node scripts/seed-full-collection.mjs --password <你的测试密码>
//   FZ_DB=data/test.db node scripts/seed-full-collection.mjs --password <你的测试密码>
//   node scripts/seed-full-collection.mjs --account demo --password <你的测试密码> --packs 60
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(__dirname, '..');
const DB_PATH = resolve(process.env.FZ_DB ?? resolve(REPO, 'data/fz.db'));

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}
const ACCOUNT = arg('account', 'demo-collector');
const PASSWORD = arg('password', '');
const PACK_COUNT = Number(arg('packs', '40'));

if (!PASSWORD) {
  console.error('缺少 --password：请显式传入测试账号密码，不要使用脚本内置口令。');
  process.exit(1);
}

// ── 卡池：与 edge/internal/api/content/cards.json 保持一致 ──
// 全收集覆盖所有已解锁卡面（含全部稀有度），占位卡（unlocked=false）不入库。
const cardsJson = JSON.parse(
  readFileSync(resolve(REPO, 'edge/internal/api/content/cards.json'), 'utf8'),
);
const ALL_CARD_IDS = cardsJson
  .filter((c) => c.unlocked)
  .map((c) => c.id)
  .sort();
const RARITY_OF = new Map(cardsJson.map((c) => [c.id, c.rarity]));
// 点位唯一来源：edge/internal/api/content/pois.json。
const poisJson = JSON.parse(
  readFileSync(resolve(REPO, 'edge/internal/api/content/pois.json'), 'utf8'),
);
const POIS = poisJson.map((poi) => poi.id);
const POI_LEVEL = Object.fromEntries(poisJson.map((poi) => [poi.id, poi.level]));

function sqlEscape(s) {
  return String(s).replace(/'/g, "''");
}

function runSql(statements) {
  const file = resolve(REPO, '.tmp-seed-full.sql');
  writeFileSync(file, statements.join('\n'), 'utf8');
  try {
    const r = spawnSync('sqlite3', ['-bail', DB_PATH, `.read ${file}`], { encoding: 'utf8' });
    if (r.status !== 0) {
      console.error(r.stdout);
      console.error(r.stderr);
      throw new Error(`sqlite3 failed (exit ${r.status})`);
    }
    return r.stdout;
  } finally {
    if (existsSync(file)) unlinkSync(file);
  }
}

if (!existsSync(DB_PATH)) {
  console.error(`数据库不存在：${DB_PATH}`);
  console.error('先启动 edge（npm run dev / npm run lan）让它建库，或用 FZ_DB 指定路径。');
  process.exit(1);
}

// ── 1. 通过 HTTP 创建玩家 + 账号（拿到真实 player_id）──
const BASE = process.env.API_BASE ?? 'http://127.0.0.1:8080';
const session = await fetch(`${BASE}/api/v1/session`, { method: 'POST' });
if (!session.ok) {
  console.error(`无法连接 edge（${BASE}）：${session.status}`);
  console.error('请先启动 edge 服务，或设置 API_BASE 指向运行中的实例。');
  process.exit(1);
}
const sessionBody = await session.json();
let playerId = sessionBody.playerId;
console.log(`[player] ${playerId}`);

const setCookies = session.headers.getSetCookie?.() ?? [];
let fzCookie = setCookies.find((c) => c.startsWith('fz_session='))?.split(';')[0] ?? '';
let headers = { Cookie: fzCookie, 'Content-Type': 'application/json' };

const bootRes = await fetch(`${BASE}/api/v1/bootstrap`, { headers });
const boot = await bootRes.json();
let authHeaders = { ...headers, 'x-csrf-token': boot.csrfToken };

const reg = await fetch(`${BASE}/api/v1/auth/register`, {
  method: 'POST',
  headers: authHeaders,
  body: JSON.stringify({ username: ACCOUNT, password: PASSWORD }),
});
if (!reg.ok) {
  const body = await reg.json().catch(() => ({}));
  if (String(body.code) === 'username_taken') {
    // 用户名已存在：改用登录，把会话绑定到已有账号玩家上。
    // 登录接口同样需要 CSRF：先取 bootstrap token，再带 x-csrf-token。
    const loginBoot = await fetch(`${BASE}/api/v1/bootstrap`, { headers });
    const loginAuthHeaders = {
      ...headers,
      'x-csrf-token': (await loginBoot.json()).csrfToken,
    };
    const loginRes = await fetch(`${BASE}/api/v1/auth/login`, {
      method: 'POST',
      headers: loginAuthHeaders,
      body: JSON.stringify({ username: ACCOUNT, password: PASSWORD }),
    });
    if (!loginRes.ok) {
      console.error(`登录失败：${loginRes.status} ${await loginRes.text()}`);
      process.exit(1);
    }
    const loginCookies = loginRes.headers.getSetCookie?.() ?? [];
    fzCookie = loginCookies.find((c) => c.startsWith('fz_session='))?.split(';')[0] ?? '';
    headers = { Cookie: fzCookie, 'Content-Type': 'application/json' };
    const account = (await loginRes.json()).account;
    playerId = account.playerId;
    console.log(`[account] 用户名已存在，登录复用 ${ACCOUNT}（player ${playerId}）`);
  } else {
    console.error(`注册失败：${reg.status} ${JSON.stringify(body)}`);
    process.exit(1);
  }
} else {
  console.log(`[account] 注册成功 ${ACCOUNT}`);
}

// ── 2. 直写 SQLite 生成全收集 + 大量卡包 ──
const now = Math.floor(Date.now() / 1000);
const stmts = [`PRAGMA foreign_keys = ON;`];

// 全收集：每个卡面一张（幂等）
const cardRows = [];
let n = 0;
for (const poi of POIS) {
  for (const id of ALL_CARD_IDS) {
    n += 1;
    cardRows.push(
      `('uc-full-${playerId}-${n}', '${sqlEscape(playerId)}', NULL, '${sqlEscape(id)}', '${sqlEscape(poi)}', ${now}, 'pack', 1, 1)`,
    );
  }
}
stmts.push(
  `INSERT OR IGNORE INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled) VALUES\n  ${cardRows.join(',\n  ')};`,
);

// dust：每个点位 500
for (const poi of POIS) {
  stmts.push(
    `INSERT INTO dust (player_id,poi_id,amount) VALUES ('${sqlEscape(playerId)}','${sqlEscape(poi)}',500)
     ON CONFLICT(player_id,poi_id) DO UPDATE SET amount = amount + 500;`,
  );
}

// 卡包：PACK_COUNT 个，卡面随机不重复（满足 UNIQUE(pack_id, card_def_id)）。
// 包型差异：卡数区间 S 3-5 / A 2-3 / B 1-2；卡池按稀有度集合分化（S 全五档、A 去 UR、B 仅 N/R/SR）。
const PACK_COUNT_RANGE = { S: [3, 5], A: [2, 3], B: [1, 2] };
const PACK_POOL_RARITIES = {
  S: ['N', 'R', 'SR', 'SSR', 'UR'],
  A: ['N', 'R', 'SR', 'SSR'],
  B: ['N', 'R', 'SR'],
};
const packs = [];
for (let i = 0; i < PACK_COUNT; i += 1) {
  const poi = POIS[i % POIS.length];
  const packType = POI_LEVEL[poi];
  const [minC, maxC] = PACK_COUNT_RANGE[packType];
  // 同包型内轮转卡数（S 包 i 恒为 3 的倍数，用 i/3 做基数）。
  const cardCount = minC + (Math.floor(i / 3) % (maxC - minC + 1));
  const pool = ALL_CARD_IDS.filter((id) => PACK_POOL_RARITIES[packType].includes(RARITY_OF.get(id)));
  const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, cardCount);
  const id = `pack-seed-${playerId}-${i}`;
  // 每 9 包一轮（S/A/B 各 3），每轮每种包型各留 1 个未开封。
  const status = i % 9 === 0 || i % 9 === 4 || i % 9 === 8 ? 'unopened' : 'opened';
  const openedAt = status === 'opened' ? `${now - i * 60}` : 'NULL';
  packs.push({ id, poi, packType, cardIds: shuffled, status });
}
stmts.push(
  `INSERT OR IGNORE INTO packs (id,player_id,pack_type,poi_id,seed,card_ids,status,granted_at,opened_at,idempotency_key) VALUES\n  ${packs
    .map(
      (p) =>
        `('${sqlEscape(p.id)}','${sqlEscape(playerId)}','${sqlEscape(p.packType)}','${sqlEscape(p.poi)}','${sqlEscape(p.id)}','${JSON.stringify(p.cardIds)}','${sqlEscape(p.status)}',${now},${p.status === 'opened' ? now : 'NULL'},'${sqlEscape(p.id)}')`,
    )
    .join(',\n  ')};`,
);

// 已开包对应的 user_cards（settled=1），让结算/记录有数据
const cardRows2 = [];
let m = 0;
for (const p of packs) {
  if (p.status !== 'opened') continue;
  for (const cardDefId of p.cardIds) {
    m += 1;
    cardRows2.push(
      `('uc-seed-${playerId}-${m}','${sqlEscape(playerId)}','${sqlEscape(p.id)}','${sqlEscape(cardDefId)}','${sqlEscape(p.poi)}',${now},'pack',0,1)`,
    );
  }
}
if (cardRows2.length) {
  stmts.push(
    `INSERT OR IGNORE INTO user_cards (id,player_id,pack_id,card_def_id,poi_id,obtained_at,source,is_new,settled) VALUES\n  ${cardRows2.join(',\n  ')};`,
  );
}

// 每日计数 + pity
const day = new Date().toISOString().slice(0, 10);
for (const poi of POIS) {
  stmts.push(
    `INSERT INTO daily_counters (player_id,day,level,used) VALUES ('${sqlEscape(playerId)}','${day}','${POI_LEVEL[poi]}',3)
     ON CONFLICT(player_id,day,level) DO UPDATE SET used = used + 3;`,
  );
}
stmts.push(
  `INSERT INTO pity (player_id,pack_type,packs_since_ssr) VALUES ('${sqlEscape(playerId)}','S',12),
   ('${sqlEscape(playerId)}','A',8), ('${sqlEscape(playerId)}','B',4)
   ON CONFLICT(player_id,pack_type) DO NOTHING;`,
);

// 签到记录：每个 seed 点位一条成功打卡，让「签到与开包记录」页有数据可看
const checkinRows = [];
let ci = 0;
for (const poi of POIS) {
  ci += 1;
  const grantedAt = now - (PACK_COUNT - ci) * 3600;
  checkinRows.push(
    `('checkin-seed-${playerId}-${ci}','${sqlEscape(playerId)}','${sqlEscape(poi)}',${grantedAt},${grantedAt},'success','')`,
  );
}
stmts.push(
  `INSERT OR IGNORE INTO checkins (id,player_id,poi_id,started_at,completed_at,result,fail_reason) VALUES\n  ${checkinRows.join(',\n  ')};`,
);

// 商店道具库存（演示账号全填：幸运符/聚宝符各 10，绝对值幂等）
stmts.push(
  `INSERT INTO player_items (player_id,item_id,qty,updated_at) VALUES
    ('${sqlEscape(playerId)}','lucky-charm',10,${now}),
    ('${sqlEscape(playerId)}','treasure-charm',10,${now})
   ON CONFLICT(player_id,item_id) DO UPDATE SET qty = excluded.qty, updated_at = ${now};`,
);

runSql(stmts);
console.log(`[done] 全收集 ${ALL_CARD_IDS.length} 张 · 卡包 ${PACK_COUNT} 个 · dust 已写入`);
console.log(`[login] 用户名=${ACCOUNT}（密码使用 --password 传入，未输出）`);
