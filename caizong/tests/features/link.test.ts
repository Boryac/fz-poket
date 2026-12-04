// v1.1 主程序联动：里程碑纯逻辑与存档字段兼容。
import { describe, expect, it } from 'vitest';
import { createInitialSave } from '../../src/game/logic';
import { FRAGMENT_DUST_RATE, normalizeSave, saveOf, useGame } from '../../src/game/store';
import { progressScore } from '../../src/game/online';
import { dailyRewardDue, eligibleMilestones } from '../../src/game/linkLogic';

const MILESTONES = [
  { id: 'main-cards-1', need: 1, reward: { kind: 'dust', qty: 10 } },
  { id: 'main-cards-3', need: 3, reward: { kind: 'dust', qty: 30 } },
  { id: 'main-cards-6', need: 6, reward: { kind: 'dust', qty: 60 } },
];

describe('主程序联动里程碑', () => {
  it('按图鉴数量筛选且跳过已领取', () => {
    const claimed = new Set(['main-cards-1']);
    const got = eligibleMilestones(MILESTONES, 3, claimed);
    expect(got.map((m) => m.id)).toEqual(['main-cards-3']);
  });

  it('未达成时不返奖励', () => {
    expect(eligibleMilestones(MILESTONES, 0, new Set())).toEqual([]);
  });

  it('每日停留奖励按日期去重', () => {
    expect(dailyRewardDue(true, undefined, '2026-12-04')).toBe(true);
    expect(dailyRewardDue(true, '2026-12-04', '2026-12-04')).toBe(false);
    expect(dailyRewardDue(false, undefined, '2026-12-04')).toBe(false);
  });
});

describe('坊巷尘单一钱包', () => {
  it('saveOf 保留 dustMerged 标记，旧档菜总尘迁移标记随存档往返', () => {
    const save = normalizeSave({ ...createInitialSave(1_700_000_000_000), dustMerged: true });
    expect(saveOf(save).dustMerged).toBe(true);
  });

  it('saveOf 保留 dust 差额基准（服务端按差分落主钱包）', () => {
    const save = normalizeSave({ ...createInitialSave(1_700_000_000_000), dust: 42 });
    expect(saveOf(save).dust).toBe(42);
  });
});

describe('碎片 ↔ 坊巷尘兑换', () => {
  it('固定汇率 1 碎片 = 10 坊巷尘，双向无手续费', () => {
    expect(FRAGMENT_DUST_RATE).toBe(10);
  });

  it('store：尘换碎片与碎片换尘，按固定汇率双向结算', () => {
    useGame.setState({ dust: 35, fragments: 4 });
    expect(useGame.getState().buyFragments(1)).toBe(true);
    expect(useGame.getState().dust).toBe(25);
    expect(useGame.getState().fragments).toBe(5);

    expect(useGame.getState().sellFragments(2)).toBe(true);
    expect(useGame.getState().dust).toBe(45);
    expect(useGame.getState().fragments).toBe(3);

    // 余额或数量不足时拒绝，余额不变。
    expect(useGame.getState().buyFragments(5)).toBe(false);
    expect(useGame.getState().dust).toBe(45);
    expect(useGame.getState().sellFragments(99)).toBe(false);
    expect(useGame.getState().dust).toBe(45);
  });
});

describe('link 存档字段', () => {
  it('旧档补默认 claimed/exchanges', () => {
    const save = normalizeSave(createInitialSave(1_700_000_000_000));
    expect(save.link?.claimed).toEqual([]);
    expect(save.link?.exchanges).toEqual([]);
  });

  it('normalizeSave 合并领取记录并通过 saveOf 往返', () => {
    const base = createInitialSave(1_700_000_000_000);
    const save = normalizeSave({
      ...base,
      link: {
        mainPlayerId: 'main-1',
        mainName: '旅人',
        claimed: ['main-cards-1'],
        exchanges: ['req-1'],
        dailyDate: '2026-12-04',
      },
    });
    const out = saveOf(save);
    expect(out.link?.mainPlayerId).toBe('main-1');
    expect(out.link?.claimed).toEqual(['main-cards-1']);
    expect(out.link?.exchanges).toEqual(['req-1']);
  });

  it('联动领取记录计入进度分，避免云存档被旧档覆盖', () => {
    const base = createInitialSave(1_700_000_000_000);
    const withLink = normalizeSave({ ...base, link: { claimed: ['a', 'b', 'c'], exchanges: [] } });
    expect(progressScore(withLink)).toBeGreaterThan(progressScore(base));
  });
});