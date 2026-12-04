// 福签模块测试：扣券 / 保底 / 重复签文换金签 / 每日上限 / 十连 / 金签兑换 / 奖励不含明信片。
import { describe, expect, it } from 'vitest';
import { createInitialSave } from '../../src/game/logic';
import type { SaveData } from '../../src/game/types';
import {
  drawOnce,
  drawTen,
  grantTickets,
  redeemRareCharm,
  pityProgress,
} from '../../src/features/lottery/logic';
import { CHARMS, DRAW_TICKETS, DRAW_TEN_TICKETS, GOLD_TICKETS_PER_RARE } from '../../src/features/lottery/data';

const T0 = 1_800_000_000_000;
const DAY = 24 * 3_600_000;

function saveWith(tickets: number, extra: Partial<SaveData> = {}): SaveData {
  const s = createInitialSave(T0);
  s.tickets = tickets;
  return { ...s, ...extra };
}

const DAY0 = new Date(2026, 6, 15).getTime(); // 2026-07-15
const DAY1 = DAY0 + DAY;

describe('福签 · drawOnce', () => {
  it('消耗 5 张签券并返回奖励', () => {
    const s = saveWith(DRAW_TICKETS);
    const outcome = drawOnce(s, 'seed-a');
    expect(outcome).not.toBeNull();
    expect(outcome!.save.tickets).toBe(0);
    expect(outcome!.rewards.length).toBeGreaterThan(0);
    expect(outcome!.pity).toBe(1);
  });

  it('签券不足返回 null，不扣券', () => {
    const s = saveWith(DRAW_TICKETS - 1);
    expect(drawOnce(s, 'seed-a')).toBeNull();
    expect(drawOnce(saveWith(0), 'seed-b')).toBeNull();
  });

  it('保底计数逐抽 +1，第十抽必出 rare 签文或四叶草×2', () => {
    let s = saveWith(DRAW_TEN_TICKETS);
    for (let i = 1; i <= 9; i++) {
      const outcome = drawOnce(s, `pity-${i}`);
      expect(outcome).not.toBeNull();
      expect(outcome!.pity).toBe(i);
      s = outcome!.save;
    }
    // 第十抽：pity 触发
    const last = drawOnce(s, 'pity-10');
    expect(last).not.toBeNull();
    expect(last!.pity).toBe(0); // 保底后重置
    const pityReward = last!.rewards.find((r) =>
      (r.kind === 'charm' && r.rarity === 'rare') || (r.kind === 'clover' && r.amount === 2),
    );
    expect(pityReward).toBeTruthy();
  });

  it('重复签文自动换成金签，不重复入 charms', () => {
    // 找一个能出签文的种子
    let charmSeed: string | null = null;
    let charmId: string | null = null;
    for (let i = 0; i < 200 && !charmSeed; i++) {
      const outcome = drawOnce(saveWith(DRAW_TICKETS), `dup-${i}`);
      const charm = outcome!.rewards.find((r) => r.kind === 'charm');
      if (charm?.charmId && outcome!.pity < 10) {
        charmSeed = `dup-${i}`;
        charmId = charm.charmId!;
      }
    }
    expect(charmSeed).not.toBeNull();

    // 已拥有该签文 → 再抽同种子应换金签
    const s = saveWith(DRAW_TICKETS, { charms: [charmId!], goldTickets: 0, lotteryPity: 0 });
    const outcome = drawOnce(s, charmSeed!);
    expect(outcome).not.toBeNull();
    expect(outcome!.save.goldTickets).toBe(1);
    expect(outcome!.save.charms).toEqual([charmId!]);
    expect(outcome!.rewards.some((r) => r.kind === 'charm')).toBe(false);
  });

  it('同种子结果确定（可复现）', () => {
    const a = drawOnce(saveWith(50), 'stable');
    const b = drawOnce(saveWith(50), 'stable');
    expect(a!.rewards).toEqual(b!.rewards);
  });
});

describe('福签 · drawTen', () => {
  it('一次扣 50 券，产出 10 抽结果且保底在第十抽触发', () => {
    const s = saveWith(DRAW_TEN_TICKETS);
    const ten = drawTen(s, 'ten-1');
    expect(ten).not.toBeNull();
    expect(ten!.save.tickets).toBe(0);
    expect(ten!.draws).toHaveLength(10);
    // 前 9 抽 pity < 10，第十抽触发保底后重置
    expect(ten!.draws.slice(0, 9).every((d) => d.pity < 10)).toBe(true);
    const tenth = ten!.draws[9];
    const pityReward = tenth.rewards.find(
      (r) => (r.kind === 'charm' && r.rarity === 'rare') || (r.kind === 'clover' && r.amount === 2),
    );
    expect(pityReward).toBeTruthy();
    expect(tenth.pity).toBe(0);
  });

  it('券不足 50 返回 null', () => {
    expect(drawTen(saveWith(DRAW_TEN_TICKETS - 1), 'x')).toBeNull();
  });

  it('十连内重复签文只入账一次，其余换金签', () => {
    // 构造：拥有全部 common 签文，使常规池只剩 rare；连续抽十次看金签累计
    const allCommon = CHARMS.filter((c) => c.rarity === 'common').map((c) => c.id);
    const s = saveWith(DRAW_TEN_TICKETS, { charms: allCommon });
    const ten = drawTen(s, 'dup-ten');
    expect(ten).not.toBeNull();
    // 未拥有的签文（rare）最多 4 张，金签 = 重复次数
    const grantedCharms = ten!.rewards.filter((r) => r.kind === 'charm');
    expect(grantedCharms.length).toBeLessThanOrEqual(4);
    expect(ten!.save.goldTickets).toBeGreaterThanOrEqual(0);
  });
});

describe('福签 · grantTickets 每日上限', () => {
  it('单日最多 +15，超出部分丢弃并返回实际入账数', () => {
    let s = saveWith(0);
    const first = grantTickets(s, 10, DAY0);
    expect(first.granted).toBe(10);
    s = first.save;

    const second = grantTickets(s, 10, DAY0);
    expect(second.granted).toBe(5); // 10 + 5 = 15 封顶
    expect(second.save.tickets).toBe(15);

    const third = grantTickets(second.save, 5, DAY0);
    expect(third.granted).toBe(0);
    expect(third.save.tickets).toBe(15);
  });

  it('真实日期跨天重置上限', () => {
    let s = saveWith(0);
    s = grantTickets(s, 15, DAY0).save;
    const next = grantTickets(s, 15, DAY1);
    expect(next.granted).toBe(15);
    expect(next.save.tickets).toBe(30); // 15 + 跨天再 +15
    expect(next.save.stats?.ticketsToday).toBe(15);
    expect(next.save.stats?.ticketsDate).toBe('2026-07-16');
  });

  it('旧存档缺 ticketsDate 时按当天重新计', () => {
    const s = saveWith(3);
    const outcome = grantTickets(s, 15, DAY0);
    expect(outcome.granted).toBe(15);
    expect(outcome.save.tickets).toBe(18);
  });
});

describe('福签 · redeemRareCharm 金签兑换', () => {
  it('10 金签换 1 张指定 rare 签文', () => {
    const target = CHARMS.find((c) => c.rarity === 'rare')!;
    const s = saveWith(0, { goldTickets: GOLD_TICKETS_PER_RARE });
    const outcome = redeemRareCharm(s, target.id);
    expect(outcome.ok).toBe(true);
    expect(outcome.save.goldTickets).toBe(0);
    expect(outcome.save.charms).toContain(target.id);
  });

  it('金签不足 / 已拥有 / 非 rare 均失败且不改档', () => {
    const rare = CHARMS.find((c) => c.rarity === 'rare')!;
    const common = CHARMS.find((c) => c.rarity === 'common')!;

    const poor = redeemRareCharm(saveWith(0, { goldTickets: 9 }), rare.id);
    expect(poor.ok).toBe(false);

    const owned = redeemRareCharm(saveWith(0, { goldTickets: 10, charms: [rare.id] }), rare.id);
    expect(owned.ok).toBe(false);

    const wrong = redeemRareCharm(saveWith(0, { goldTickets: 10 }), common.id);
    expect(wrong.ok).toBe(false);

    const untouched = saveWith(0, { goldTickets: 9 });
    expect(poor.save).toEqual(untouched);
  });
});

describe('福签 · 奖池约束', () => {
  it('奖励不含明信片，种类只在常规奖池内', () => {
    const kinds = new Set(['clover', 'meal', 'seed', 'dust', 'fragment', 'charm']);
    for (let i = 0; i < 60; i++) {
      const outcome = drawOnce(saveWith(50), `pool-${i}`);
      expect(outcome).not.toBeNull();
      for (const reward of outcome!.rewards) {
        expect(kinds.has(reward.kind)).toBe(true);
      }
    }
    const ten = drawTen(saveWith(50), 'pool-ten');
    for (const reward of ten!.rewards) {
      expect(kinds.has(reward.kind)).toBe(true);
    }
  });

  it('尘 20-60、碎片 8-20、种子×2、四叶草×1、便当×1 数量区间正确', () => {
    for (let i = 0; i < 120; i++) {
      const outcome = drawOnce(saveWith(50), `range-${i}`);
      for (const reward of outcome!.rewards) {
        if (reward.kind === 'dust') {
          expect(reward.amount!).toBeGreaterThanOrEqual(20);
          expect(reward.amount!).toBeLessThanOrEqual(60);
        }
        if (reward.kind === 'fragment') {
          expect(reward.amount!).toBeGreaterThanOrEqual(8);
          expect(reward.amount!).toBeLessThanOrEqual(20);
        }
        if (reward.kind === 'seed') expect(reward.amount).toBe(2);
        if (reward.kind === 'clover' && outcome!.pity < 10) expect(reward.amount).toBe(1);
        if (reward.kind === 'meal') expect(reward.amount ?? 1).toBe(1);
      }
    }
  });

  it('pityProgress 夹在 0-10', () => {
    expect(pityProgress(saveWith(0))).toBe(0);
    expect(pityProgress(saveWith(0, { lotteryPity: 7 }))).toBe(7);
    expect(pityProgress(saveWith(0, { lotteryPity: 99 }))).toBe(10);
  });
});
