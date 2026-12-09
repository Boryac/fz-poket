#!/usr/bin/env python3
"""seed-test-account.py — 把测试账号补齐为「剧情全解锁 + 主玩法与全部子玩法全收集」。

直写 SQLite（主程序 user_cards/packs/dust/fragments/player_items + 菜总 cz_saves JSON）。
可重复运行：卡牌副本按每卡下限补齐，卡包按每种包型补到目标数量，余额直接置为目标值。

用法：
  python3 scripts/seed-test-account.py --db /opt/fzpoket/data/fz.db --account test01
  python3 scripts/seed-internal-account.py --db /opt/fzpoket/data/fz.db --account lfdemo01 \
      --dust 200000 --fragments 50000 --copies 30 --packs-per-type 100

注意：脚本只改数据，不启动服务；线上执行前先停 fz-edge 并备份数据库。
"""
import argparse
import json
import random
import sqlite3
import time
import uuid
from datetime import datetime, timezone

# ── 菜总静态目录（与 caizong/src/game/data.ts、features/*/data.ts 保持一致）──
POSTCARDS = [
    'postcard-ur-01-aixinshu-winter',
    'postcard-sr-01-nanhoujie-winter', 'postcard-sr-02-yantaishan-winter',
    'postcard-sr-03-shoushanshi-autumn', 'postcard-sr-04-chuanzheng-winter',
    'postcard-sr-05-shizhushan-autumn',
    'postcard-ssr-01-lanyanlei-summer', 'postcard-ssr-02-huangbo-autumn',
    'postcard-sp-01-chuanzheng-night', 'postcard-sp-02-chuanzheng-dock',
] + [f'postcard-n-{i:02d}-' + slug for i, slug in enumerate([
    'yushan-winter', 'minjiang-summer', 'aojiu-spring', 'luozhou-winter',
    'senlingongyuan-spring', 'langqi-summer', 'bingxin-autumn', 'qishan-summer',
    'ganlan-spring', 'huangqi-summer', 'xiuzhengu-summer', 'honglin-spring',
    'fengan-autumn', 'qingyun-summer', 'zhuangzhai-spring', 'shipaiyang-summer',
    'fengchetian-spring', 'guangbing-winter',
], start=1)] + [f'postcard-r-{i:02d}-' + slug for i, slug in enumerate([
    'xihu-spring', 'shangxiahang-autumn', 'liangcuo-autumn', 'gushan-summer',
    'luoxingta-winter', 'xianyinggong-spring', 'tanshishan-autumn', 'qida-summer',
    'she-spring', 'songkou-autumn',
], start=1)]

DISTRICTS = ['gulou', 'taijiang', 'cangshan', 'jinan', 'mawei', 'changle',
             'minhou', 'lianjiang', 'luoyuan', 'minqing', 'yongtai', 'pingtan', 'fuqing']

HIDDEN = ['hidden-chuanzheng-night', 'hidden-sanfang-lantern', 'hidden-minjiang-lights',
          'hidden-twin-pagodas', 'hidden-minan-ancient']
NOTES = [f'note-{name}-{i:02d}' for name in ('chuanzheng', 'sanfang', 'minjiang', 'pagodas', 'minan')
         for i in (1, 2, 3)]
UR_CARDS = ['card-ur-02-chuanzheng', 'card-ur-01-sanfang-qixiang-night',
            'card-ur-02-min-river-light-show', 'card-ur-03-twin-pagodas', 'card-ur-04']
ACHIEVEMENTS = [
    'trip-1', 'trip-10', 'trip-50', 'postcard-1', 'postcard-10', 'postcard-30',
    'album-architecture', 'album-taste', 'postcard-ssr', 'harvest-1', 'harvest-20',
    'meal-1', 'meal-10', 'furniture-3', 'furniture-all', 'visitor-1', 'visitor-5',
    'gift-1', 'feed-3', 'shop-2', 'shop-3', 'dust-1000', 'special-1',
    'special-postcards', 'special-notes',
]
TITLES = ['first-step', 'walker', 'veteran', 'collector', 'gardener', 'chef',
          'host', 'lucky', 'social', 'guide', 'curator', 'gourmand']
CHARMS = [f'charm-{i:02d}' for i in range(1, 17)]
FURNITURE = ['teaTable', 'rockingChair', 'bookshelf', 'catBed', 'lantern']
SEEDS = ['greens', 'radish', 'pumpkin']
MEALS = ['guobianhu', 'luobofan', 'nanguatang', 'fotiaoqiang']
ITEMS = ['food', 'umbrella', 'map', 'tea', 'seal', 'clover']
FRIENDS = ['bee', 'bird', 'butterfly', 'crab', 'frog', 'mouse', 'snail', 'turtle']
FEEDS = SEEDS + MEALS + ['tea', 'seal']
COMMON_CARDS = ['card-n-01-yuwan', 'card-n-02-rouyan']
PACK_RARITIES = {'S': {'N', 'R', 'SR', 'SSR', 'UR'}, 'A': {'N', 'R', 'SR', 'SSR'}, 'B': {'N', 'R', 'SR'}}
PACK_CARD_RANGE = {'S': (3, 5), 'A': (2, 3), 'B': (1, 2)}

CARDS = [
    ('card-n-01', 'poi-sanfang', 'N'),
    ('card-n-02', 'poi-sanfang', 'N'),
    ('card-sr-01', 'poi-sanfang', 'SR'),
    ('card-sr-03', 'poi-sanfang', 'SR'),
    ('card-ssr-02', 'poi-shangxiahang', 'SSR'),
    ('card-ur-02-chuanzheng', 'poi-mawei', 'UR'),
    ('card-n-03-taro-paste', 'poi-sanfang', 'N'),
    ('card-n-04-guangbing', 'poi-sanfang', 'N'),
    ('card-n-05-oyster-cake', 'poi-zhongzhou', 'N'),
    ('card-n-06-sugar-scallion-cake', 'poi-sanfang', 'N'),
    ('card-n-07-minqing-rice-noodles', 'poi-minqing-honglin', 'N'),
    ('card-n-08-aojiu-porridge', 'poi-sanfang', 'N'),
    ('card-n-09-banyan-tree', 'poi-xihu', 'N'),
    ('card-n-10-wushan', 'poi-wuta', 'N'),
    ('card-n-11-yushan', 'poi-baita', 'N'),
    ('card-n-12-gushan', 'poi-gushan', 'N'),
    ('card-n-13-min-river', 'poi-zhongzhou', 'N'),
    ('card-n-14-west-lake-willow', 'poi-xihu', 'N'),
    ('card-n-15-zuohai', 'poi-xihu', 'N'),
    ('card-n-16-fuzhou-goldfish', 'poi-xihu', 'N'),
    ('card-r-01-shoushan-stone', 'poi-gushan', 'R'),
    ('card-r-02-lacquer-thread-carving', 'poi-shangxiahang', 'R'),
    ('card-r-03-jasmine-tea', 'poi-sanfang', 'R'),
    ('card-r-04-min-opera', 'poi-shangxiahang', 'R'),
    ('card-r-05-youshen-festival', 'poi-lianjiang-qida', 'R'),
    ('card-r-06-yantai-mountain', 'poi-yantai', 'R'),
    ('card-r-07-liangcuo-village', 'poi-yantai', 'R'),
    ('card-r-08-xichan-temple', 'poi-xihu', 'R'),
    ('card-r-09-gushan-yongquan-temple', 'poi-gushan', 'R'),
    ('card-r-10-min-river-night-cruise', 'poi-zhongzhou', 'R'),
    ('card-r-11-xuefeng-temple', 'poi-minhou-xuefeng', 'R'),
    ('card-r-12-she-costume', 'poi-luoyuan-she', 'R'),
    ('card-sr-04-white-pagoda', 'poi-baita', 'SR'),
    ('card-sr-05-black-pagoda', 'poi-wuta', 'SR'),
    ('card-sr-06-hualin-temple', 'poi-sanfang', 'SR'),
    ('card-sr-07-luoxing-pagoda', 'poi-mawei', 'SR'),
    ('card-sr-08-min-river-heart', 'poi-zhongzhou', 'SR'),
    ('card-sr-09-yan-fu-residence', 'poi-sanfang', 'SR'),
    ('card-sr-10-qi-jiguang-temple', 'poi-baita', 'SR'),
    ('card-sr-11-tanshishan-site', 'poi-minhou-tanshi', 'SR'),
    ('card-sr-12-huangbo-temple', 'poi-fuqing-huangbo', 'SR'),
    ('card-ssr-01-sanfang-qixiang', 'poi-sanfang', 'SSR'),
    ('card-ssr-03-shipbuilding-garden', 'poi-mawei', 'SSR'),
    ('card-ssr-04-tianhuang-carving', 'poi-gushan', 'SSR'),
    ('card-ssr-05-fuzhou-old-house', 'poi-shangxiahang', 'SSR'),
    ('card-ssr-06-mindu-fu', 'poi-sanfang', 'SSR'),
    ('card-ur-01-sanfang-qixiang-night', 'poi-sanfang', 'UR'),
    ('card-ur-02-min-river-light-show', 'poi-zhongzhou', 'UR'),
    ('card-ur-03-twin-pagodas', 'poi-wuta', 'UR'),
    ('card-n-17', 'poi-sanfang', 'N'),
    ('card-n-18', 'poi-sanfang', 'N'),
    ('card-n-19', 'poi-sanfang', 'N'),
    ('card-n-20', 'poi-sanfang', 'N'),
    ('card-n-21', 'poi-wenquan', 'N'),
    ('card-r-13', 'poi-sanfang', 'R'),
    ('card-r-14', 'poi-shangxiahang', 'R'),
    ('card-r-15', 'poi-shangxiahang', 'R'),
    ('card-sr-13', 'poi-gushan', 'SR'),
    ('card-sr-14', 'poi-wenquan', 'SR'),
    ('card-sr-15', 'poi-yantai', 'SR'),
    ('card-ssr-07', 'poi-yungtai-qingyun', 'SSR'),
    ('card-ssr-08', 'poi-minhou-wuhu', 'SSR'),
    ('card-ur-04', 'poi-mawei', 'UR'),
]


def rarity_of(card_id: str) -> str:
    if card_id.startswith('card-ur-') or card_id == 'card-ur-02-chuanzheng':
        return 'UR'
    if card_id.startswith('card-ssr-'):
        return 'SSR'
    if card_id.startswith('card-sr-'):
        return 'SR'
    if card_id.startswith('card-r-'):
        return 'R'
    return 'N'


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', default='data/fz.db')
    ap.add_argument('--account', default='lfdemo01')
    ap.add_argument('--dust', type=int, default=200000)
    ap.add_argument('--fragments', type=int, default=50000)
    ap.add_argument('--copies', type=int, default=30, help='每张卡至少保留的副本数')
    ap.add_argument('--packs-per-type', type=int, default=100, help='S/A/B 每种至少保留的未开封卡包数')
    ap.add_argument('--story-mode', choices=['skipped', 'fresh'], default='skipped',
                    help='skipped=剧情跳过全解锁（默认）；fresh=剧情从头开始但六项全解锁（max_act_id 记为末幕 act5）')
    args = ap.parse_args()

    con = sqlite3.connect(args.db, timeout=30)
    con.execute('PRAGMA busy_timeout = 30000')
    con.execute('PRAGMA foreign_keys = ON')
    now_s = int(time.time())
    now_ms = now_s * 1000
    today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
    month = today[:7]

    row = con.execute('SELECT player_id FROM accounts WHERE username = ?', (args.account,)).fetchone()
    if not row:
        raise SystemExit(f'account not found: {args.account}')
    pid = row[0]

    # ── 1. 主玩法：按全卡目录补足副本（新账号没有存量卡，不能靠现有行推导）──
    by_card = dict(con.execute(
        'SELECT card_def_id, COUNT(*) FROM user_cards WHERE player_id = ? GROUP BY card_def_id', (pid,)
    ).fetchall())
    all_cards = sorted(cid for cid, _poi, _rarity in CARDS)
    card_meta = {cid: poi for cid, poi, _rarity in CARDS}
    default_poi = next(iter(con.execute(
        'SELECT poi_id FROM dust WHERE player_id = ? ORDER BY amount DESC LIMIT 1', (pid,)
    ).fetchall()), ('poi-sanfang',))[0]
    added_cards = 0
    for card in all_cards:
        missing = args.copies - by_card.get(card, 0)
        for _ in range(max(0, missing)):
            con.execute(
                'INSERT INTO user_cards (id, player_id, pack_id, card_def_id, poi_id, obtained_at, source, is_new, settled, decomposed) '
                'VALUES (?,?,NULL,?,?,?,?,0,1,0)',
                (f'uc-test-{uuid.uuid4().hex}', pid, card, card_meta[card], now_s, 'seed'),
            )
            added_cards += 1

    # ── 2. 主玩法：未开封卡包补足（S/A/B 各 packs_per_type）──
    pool = [cid for cid, _poi, rarity in CARDS if rarity in PACK_RARITIES['S']]
    pack_poi = dict(con.execute(
        'SELECT pack_type, MIN(poi_id) FROM packs WHERE player_id = ? GROUP BY pack_type', (pid,)
    ).fetchall())
    for idx, pack_type in enumerate(('S', 'A', 'B')):
        poi = pack_poi.get(pack_type) or (default_poi if idx == 0 else ['poi-xihu', 'poi-mawei', 'poi-sanfang'][idx % 3])
        have = con.execute(
            "SELECT COUNT(*) FROM packs WHERE player_id = ? AND pack_type = ? AND status = 'unopened'",
            (pid, pack_type),
        ).fetchone()[0]
        cards = [cid for cid, _poi, rarity in CARDS if rarity in PACK_RARITIES[pack_type]]
        lo, hi = PACK_CARD_RANGE[pack_type]
        for i in range(max(0, args.packs_per_type - have)):
            pk = f'pack-internal-{pack_type}-{i}-{uuid.uuid4().hex[:8]}'
            sample = random.sample(cards, min(random.randint(lo, hi), len(cards)))
            con.execute(
                'INSERT INTO packs (id, player_id, pack_type, poi_id, seed, card_ids, status, granted_at, opened_at, idempotency_key) '
                'VALUES (?,?,?,?,?,?,?,?,NULL,?)',
                (pk, pid, pack_type, poi, pk, json.dumps(sample), 'unopened', now_s, pk),
            )

    # ── 3. 主玩法：钱包与耗材 ──
    dust_before = con.execute('SELECT COALESCE(SUM(amount),0) FROM dust WHERE player_id = ?', (pid,)).fetchone()[0]
    frag_before = con.execute('SELECT COALESCE(amount,0) FROM fragments WHERE player_id = ?', (pid,)).fetchone()[0] \
        if con.execute('SELECT COUNT(*) FROM fragments WHERE player_id = ?', (pid,)).fetchone()[0] else 0
    dust_rows = con.execute('SELECT poi_id FROM dust WHERE player_id = ? ORDER BY poi_id', (pid,)).fetchall()
    if not dust_rows:
        dust_rows = [(default_poi,)]
    per = max(1, args.dust // len(dust_rows))
    for i, (poi,) in enumerate(dust_rows):
        amount = args.dust - per * (len(dust_rows) - 1) if i == 0 else per
        con.execute(
            'INSERT INTO dust (player_id, poi_id, amount) VALUES (?,?,?) '
            'ON CONFLICT(player_id, poi_id) DO UPDATE SET amount = excluded.amount',
            (pid, poi, amount),
        )
    con.execute(
        'INSERT INTO fragments (player_id, amount) VALUES (?,?) '
        'ON CONFLICT(player_id) DO UPDATE SET amount = excluded.amount',
        (pid, args.fragments),
    )
    for item in ('lucky-charm', 'treasure-charm'):
        con.execute(
            'INSERT INTO player_items (player_id, item_id, qty, updated_at) VALUES (?,?,999,?) '
            'ON CONFLICT(player_id, item_id) DO UPDATE SET qty = 999, updated_at = excluded.updated_at',
            (pid, item, now_s),
        )
    for currency, before, after in (('dust', dust_before, args.dust), ('fragment', frag_before, args.fragments)):
        delta = after - before
        if delta:
            con.execute(
                'INSERT INTO economy_ledger (player_id, currency, delta, balance_after, source, ref_type, ref_id, idem_key, created_at) '
                "VALUES (?,?,?,?,'seed','demo','internal-account',?,?) ON CONFLICT(idem_key) DO NOTHING",
                (pid, currency, delta, after, f'seed:internal:{currency}:{pid}', now_s),
            )

    # ── 4. 菜总：全部存档字段 ──
    save_row = con.execute('SELECT version, json FROM cz_saves WHERE player_id = ?', (pid,)).fetchone()
    save = json.loads(save_row[1]) if save_row else {}
    version = (save_row[0] if save_row else 0) + 1
    save.update({
        'version': 1,
        'shopLevel': 3,
        'build': 0,
        'dust': args.dust,
        'dustMerged': True,
        'fragments': args.fragments,
        'fragmentsMerged': True,
        'items': {k: 999 for k in ITEMS},
        'cards': {k: 999 for k in COMMON_CARDS},
        'postcards': POSTCARDS,
        'diaries': save.get('diaries') or [],
        'trip': None,
        'dustJar': {'amount': 240, 'updatedAt': now_ms},
        'daily': {'date': today, 'trips': 0},
        'stats': {
            'trips': 300, 'postcards': len(POSTCARDS), 'cards': 999, 'dust': args.dust,
            'harvests': 100, 'meals': 100, 'visits': 100, 'gifts': 100, 'feeds': 100,
            'orders': 50, 'lottery': 50, 'stamps': len(DISTRICTS),
            'titledTrips': 300, 'ticketsToday': 0, 'ticketsDate': today,
            'hiddenTrips': 20, 'urUnlocks': len(UR_CARDS),
        },
        'timeScale': 1,
        'lastSeenAt': now_ms,
        'garden': {
            'plots': [
                {'seedId': 'greens', 'plantedAt': now_ms - 3_600_000},
                {'seedId': 'radish', 'plantedAt': now_ms - 3 * 3_600_000},
                {'seedId': 'pumpkin', 'plantedAt': now_ms - 8 * 3_600_000},
            ],
            'seeds': {k: 999 for k in SEEDS},
        },
        'pantry': {k: 999 for k in SEEDS},
        'meals': {k: 999 for k in MEALS},
        'furniture': {'owned': FURNITURE, 'placed': FURNITURE[:3]},
        'visitor': None,
        'visitorNextAt': now_ms + 120_000,
        'friends': {k: 99 for k in FRIENDS},
        'mailbox': save.get('mailbox') or [],
        'achievements': ACHIEVEMENTS,
        'newbieGiftClaimed': True,
        'title': {'equipped': 'curator', 'unlocked': TITLES, 'insight': {k: 5 for k in TITLES}},
        'tickets': 999,
        'goldTickets': 999,
        'lotteryPity': 0,
        'charms': CHARMS,
        'cloverPatch': {'amount': 20, 'updatedAt': now_ms},
        'affinity': {k: 5 for k in FRIENDS},
        'tasteNotes': {f: {feed: 'like' for feed in FEEDS} for f in FRIENDS},
        'mood': {'value': 100, 'updatedAt': now_ms},
        'wall': POSTCARDS[:3],
        'order': None,
        'stamps': {d: {'firstAt': now_ms - 86_400_000, 'count': 3} for d in DISTRICTS},
        'monthly': {
            'month': month, 'trips': 300, 'postcards': len(POSTCARDS), 'regions': DISTRICTS,
            'meals': 100, 'visits': 100, 'tickets': 999, 'dust': args.dust,
        },
        'urCards': UR_CARDS,
        'hiddenUnlocks': HIDDEN,
        'specialNotes': NOTES,
        'specialVisits': {h: 5 for h in HIDDEN},
        'link': save.get('link') or {},
    })
    raw = json.dumps(save, ensure_ascii=False, separators=(',', ':'))
    if save_row:
        con.execute(
            'UPDATE cz_saves SET version = ?, json = ?, postcards = ?, achievements = ?, trips = ?, shop_level = ?, updated_at = ? '
            'WHERE player_id = ?',
            (version, raw, len(POSTCARDS), len(ACHIEVEMENTS), 300, 3, now_ms, pid),
        )
    else:
        con.execute(
            'INSERT INTO cz_saves (player_id, version, json, postcards, achievements, trips, shop_level, updated_at) '
            'VALUES (?,?,?,?,?,?,?,?)',
            (pid, version, raw, len(POSTCARDS), len(ACHIEVEMENTS), 300, 3, now_ms),
        )

    # ── 5. 剧情：skipped=跳过全解锁；fresh=从头开始玩但六项已解锁（播放位 act1，解锁位 max_act_id=act5）──
    if args.story_mode == 'fresh':
        con.execute(
            'INSERT INTO story_state (player_id, act_id, max_act_id, beat, skipped, updated_at) VALUES (?, ?, ?, 0, 0, ?) '
            'ON CONFLICT(player_id) DO UPDATE SET act_id = excluded.act_id, max_act_id = excluded.max_act_id, '
            'beat = 0, skipped = 0, updated_at = excluded.updated_at',
            (pid, 'act1', 'act5', now_s),
        )
        con.execute('DELETE FROM story_steps WHERE player_id = ?', (pid,))
        con.execute('DELETE FROM story_grants WHERE player_id = ?', (pid,))
    else:
        con.execute(
            'INSERT INTO story_state (player_id, act_id, beat, skipped, updated_at) VALUES (?, ?, 0, 1, ?) '
            'ON CONFLICT(player_id) DO UPDATE SET act_id = excluded.act_id, beat = 0, skipped = 1, updated_at = excluded.updated_at',
            (pid, '', now_s),
        )

    con.commit()
    total_cards = con.execute('SELECT COUNT(*) FROM user_cards WHERE player_id = ?', (pid,)).fetchone()[0]
    unopened = con.execute("SELECT COUNT(*) FROM packs WHERE player_id = ? AND status='unopened'", (pid,)).fetchone()[0]
    print(f'[done] player={pid} 卡牌副本={total_cards}(+{added_cards}) 未开封卡包={unopened} '
          f'dust={args.dust} fragments={args.fragments}')
    print(f'[caizong] postcards={len(POSTCARDS)} achievements={len(ACHIEVEMENTS)} '
          f'stamps={len(DISTRICTS)} titles={len(TITLES)} charms={len(CHARMS)} notes={len(NOTES)}')
    state = con.execute(
        'SELECT skipped, act_id, max_act_id FROM story_state WHERE player_id = ?', (pid,)
    ).fetchone()
    print(f'[story] mode={args.story_mode} skipped={state[0]} act={state[1] or "(未开始)"} max={state[2]} '
          f'steps={con.execute("SELECT COUNT(*) FROM story_steps WHERE player_id = ?", (pid,)).fetchone()[0]}'
          f'；[account] {args.account}')
    con.close()


if __name__ == '__main__':
    main()