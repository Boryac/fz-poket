// v1.1 主程序联动：里程碑纯逻辑与存档字段兼容。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialSave } from '../../src/game/logic';
import { normalizeSave, saveOf, useGame } from '../../src/game/store';
import { buyFragments, sellFragments, useOnline } from '../../src/game/online';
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

describe('碎片 ↔ 坊巷尘兑换（服务端权威）', () => {
  const CSRF = '{{CSRF_TOKEN_EXCHANGE_TEST}}';
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    // online.ts 的 scheduleSync 依赖 window 计时器；node 环境用假 window 兜底。
    const timers: number[] = [];
    const fakeWindow = {
      setTimeout: (cb: () => void) => {
        timers.push(timers.length + 1);
        void cb;
        return timers.length;
      },
      clearTimeout: () => {},
      addEventListener: () => {},
      parent: null as unknown as Window,
    };
    fakeWindow.parent = fakeWindow as unknown as Window;
    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', { baseURI: 'https://example.test/caizong/', addEventListener: () => {} });
    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/fragments/exchange')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, dust: 25, fragments: 5, rate: 10, already: false }) } as unknown as Response;
      }
      if (url.includes('/api/save')) {
        return { ok: true, status: 200, json: async () => ({ version: 1, dust: 0, fragments: 0 }) } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    useOnline.setState({ status: 'online', csrfToken: CSRF, syncError: null });
    useGame.setState({ ...normalizeSave(createInitialSave(1_700_000_000_000)), dust: 0, fragments: 0, booted: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function exchangeCall() {
    return fetchMock.mock.calls.find((call) => String(call[0]).includes('/api/v1/fragments/exchange'));
  }

  it('buyFragments 调主程序兑换接口并应用服务端余额', async () => {
    const ok = await buyFragments(1);
    expect(ok).toBe(true);
    expect(useGame.getState().dust).toBe(25);
    expect(useGame.getState().fragments).toBe(5);

    const call = exchangeCall();
    expect(call).toBeDefined();
    const init = call?.[1] as RequestInit;
    expect(init.headers).toMatchObject({ 'X-CSRF-Token': CSRF });
    const body = JSON.parse(String(init.body)) as { direction: string; count: number; requestId: string };
    expect(body.direction).toBe('dust-to-fragments');
    expect(body.count).toBe(1);
    expect(body.requestId).toMatch(/^[A-Za-z0-9_-]{6,80}$/);
  });

  it('sellFragments 反向兑换，携带服务端幂等请求号', async () => {
    const ok = await sellFragments(1);
    expect(ok).toBe(true);
    const body = JSON.parse(String((exchangeCall()?.[1] as RequestInit).body)) as { direction: string };
    expect(body.direction).toBe('fragments-to-dust');
  });

  it('服务端失败时不落本地奖励', async () => {
    fetchMock.mockImplementationOnce(async () => {
      throw new Error('network down');
    });
    const ok = await buyFragments(1);
    expect(ok).toBe(false);
    expect(useGame.getState().dust).toBe(0);
    expect(useGame.getState().fragments).toBe(0);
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
});