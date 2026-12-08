// P0-2 回归：对战选卡副本数取真实来源（bootstrap/collection 的 count）。
// 覆盖「每卡一条 + count」口径下的副本统计与 N×10 注额凑齐。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as battleApi from '@/api/battle';
import { ownedCountMap, resolveBattleBack, resultCopy } from '@/pages/BattlePage';
import { useBattleStore } from '@/store/useBattleStore';
import type { UserCard } from '@/types';

function card(cardDefId: string, count: number): UserCard {
  return {
    id: `uc-${cardDefId}`,
    packId: '',
    cardDefId,
    poiId: '',
    obtainedAt: '2026-12-05T00:00:00.000Z',
    source: 'pack',
    isNew: false,
    settled: true,
    count,
  };
}

describe('对战选卡副本数', () => {
  beforeEach(() => {
    useBattleStore.setState({ stakeRarity: 'N', stake: {} });
  });

  it('bootstrap 每卡一条带 count 时，副本数取 count 而非行数', () => {
    const counts = ownedCountMap([card('card-n-01', 15)]);
    expect(counts.get('card-n-01')).toBe(15);
  });

  it('N×10 档可凑齐：重复卡按 count 计入赌注', () => {
    const counts = ownedCountMap([card('card-n-01', 15)]);
    const owned = counts.get('card-n-01') ?? 0;
    useBattleStore.getState().toggleStakeCard('card-n-01', owned, 10);
    const stake = useBattleStore.getState().stake;
    expect(stake['card-n-01']).toBe(10);
    expect(Object.values(stake).reduce((sum, value) => sum + value, 0)).toBe(10);
  });

  it('副本不足时按实际持有数下注，凑不满一注', () => {
    const counts = ownedCountMap([card('card-n-01', 4)]);
    const owned = counts.get('card-n-01') ?? 0;
    useBattleStore.getState().toggleStakeCard('card-n-01', owned, 10);
    expect(useBattleStore.getState().stake['card-n-01']).toBe(4);
    expect(Object.values(useBattleStore.getState().stake).reduce((sum, value) => sum + value, 0)).toBe(4);
  });

  it('多卡凑注：每张卡最多投入 required 张，总注额封顶', () => {
    const counts = ownedCountMap([card('card-n-01', 15), card('card-n-02', 8)]);
    const toggle = useBattleStore.getState().toggleStakeCard;
    toggle('card-n-01', counts.get('card-n-01') ?? 0, 10);
    toggle('card-n-02', counts.get('card-n-02') ?? 0, 10);
    const stake = useBattleStore.getState().stake;
    expect(stake['card-n-01']).toBe(10);
    // 第二张只补足剩余 0，已满则不再投入。
    expect(Object.values(stake).reduce((sum, value) => sum + value, 0)).toBe(10);
  });
});

describe('对战结算展示', () => {
  it('各结果的标记与说明文案正确', () => {
    expect(resultCopy('win')).toEqual({ mark: '胜利', sub: '你从全图鉴中抽到了这些卡牌', cls: 'win' });
    expect(resultCopy('lose')).toEqual({ mark: '惜败', sub: '这局的赌注卡牌已经消失', cls: 'lose' });
    expect(resultCopy('draw')).toEqual({ mark: '平局', sub: '三轮平局，双方赌注原样退回', cls: 'draw' });
    expect(resultCopy('abandoned')).toEqual({
      mark: '对局异常',
      sub: '结算服务异常，对局已放弃，赌注已退回',
      cls: 'abandoned',
    });
    expect(resultCopy('cancelled')).toEqual({ mark: '已取消', sub: '对局已取消，赌注已退回', cls: '' });
  });
});

describe('对战返回状态机', () => {
  it('准备阶段返回回主页面，队列返回取消匹配', () => {
    expect(resolveBattleBack('prep')).toBe('to-map');
    expect(resolveBattleBack('queue')).toBe('cancel-queue');
  });

  it('对局中（matched/playing/roundEnd）返回一律走二次确认', () => {
    expect(resolveBattleBack('matched')).toBe('confirm-forfeit');
    expect(resolveBattleBack('playing')).toBe('confirm-forfeit');
    expect(resolveBattleBack('roundEnd')).toBe('confirm-forfeit');
  });

  it('结算阶段返回先清理再回主页面', () => {
    expect(resolveBattleBack('result')).toBe('reset-and-map');
  });
});

describe('默认无伙伴（全题库）入队', () => {
  beforeEach(() => {
    useBattleStore.setState({
      characterId: '',
      stake: { 'card-sr-01': 1 },
      loadoutCardIds: [],
      error: null,
      phase: 'prep',
    });
  });

  it('characterId 为空且已选赌注时，joinQueue 正常发起入队而不报错', async () => {
    const spy = vi.spyOn(battleApi, 'joinBattleQueue').mockResolvedValue();
    await useBattleStore.getState().joinQueue();
    expect(spy).toHaveBeenCalledWith('', [{ cardDefId: 'card-sr-01', copies: 1 }], []);
    expect(useBattleStore.getState().error).toBeNull();
    expect(useBattleStore.getState().phase).toBe('queue');
    spy.mockRestore();
  });

  it('未选赌注时拦截并提示请先选择赌注', async () => {
    useBattleStore.setState({ stake: {} });
    await useBattleStore.getState().joinQueue();
    expect(useBattleStore.getState().error).toBe('请先选择赌注');
    expect(useBattleStore.getState().phase).toBe('prep');
  });
});
