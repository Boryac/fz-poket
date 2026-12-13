import { describe, expect, it, vi, beforeEach } from 'vitest';
import { emitBattleVfx, subscribeBattleVfx, type BattleVfxEvent } from '@/components/battle/BattleVfxCanvas';
import { battleSfx } from '@/components/battle/battleSfx';
import { useGameStore } from '@/store/useGameStore';
import * as battleApi from '@/api/battle';
import { normalizeTftLobby, useTftStore } from '@/store/useTftStore';
import { SYNERGIES } from '@/data/synergies';
import { SYNERGY_VISUAL, computeUnitPower, rarityPassiveLabel } from '@/components/battle/BattleVisuals';

vi.mock('@/api/battle', async () => {
  const actual = await vi.importActual<typeof import('@/api/battle')>('@/api/battle');
  return {
    ...actual,
    sendTftAction: vi.fn().mockResolvedValue(undefined),
  };
});

describe('Battle VFX & Surrender', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('delivers VFX events to subscribers and stops after unsubscribe', () => {
    const received: BattleVfxEvent[] = [];
    const unsub = subscribeBattleVfx((ev) => received.push(ev));

    emitBattleVfx({ type: 'starMerge', star: 3 });
    emitBattleVfx({ type: 'skillCast', skill: 'wager' });
    unsub();
    emitBattleVfx({ type: 'prismaticFlash' });

    expect(received).toHaveLength(2);
    expect(received[0]).toEqual({ type: 'starMerge', star: 3 });
    expect(received[1]).toEqual({ type: 'skillCast', skill: 'wager' });
  });

  it('executes battleSfx safely in headless environment', () => {
    useGameStore.setState({ soundEnabled: true });
    expect(() => {
      battleSfx.starMerge(3);
      battleSfx.skill('break');
      battleSfx.correct(3);
      battleSfx.wrong();
      battleSfx.damage(true);
      battleSfx.prismatic();
      battleSfx.victory();
      battleSfx.eliminated();
      battleSfx.shopRoll();
      battleSfx.buy();
      battleSfx.surrender();
      battleSfx.turnStart();
    }).not.toThrow();

    useGameStore.setState({ soundEnabled: false });
    expect(() => battleSfx.starMerge(2)).not.toThrow();
  });

  it('calls sendTftAction with surrender when useTftStore.surrender is invoked', async () => {
    useTftStore.setState({
      lobby: {
        matchId: 'tft-unit-1',
        mode: 'free',
        stage: 1,
        phase: 'prep',
        deadline: Date.now() + 20000,
        serverNow: Date.now(),
        youSeat: 0,
        seats: [],
        finished: false,
      },
    });

    await useTftStore.getState().surrender();

    expect(battleApi.sendTftAction).toHaveBeenCalledTimes(1);
    expect(battleApi.sendTftAction).toHaveBeenCalledWith({
      matchId: 'tft-unit-1',
      action: 'surrender',
    });
  });

  it('normalizes null Go slices in TFT lobby snapshots to empty arrays', () => {
    const raw = {
      matchId: 'tft-null-test',
      mode: 'free',
      stage: 1,
      phase: 'augment',
      deadline: 1000,
      serverNow: 900,
      youSeat: 0,
      finished: false,
      seats: [
        {
          index: 0,
          playerId: 'p1',
          name: '玩家',
          isBot: false,
          hp: 100,
          gold: 10,
          level: 3,
          xp: 0,
          xpNext: 4,
          streak: 0,
          board: null,
          bench: null,
          shop: null,
          activeSynergies: null,
          augments: null,
          ready: false,
          eliminated: false,
          rank: 0,
          rewardDust: 0,
          rewardScore: 0,
        },
      ],
      me: {
        index: 0,
        playerId: 'p1',
        name: '玩家',
        isBot: false,
        hp: 100,
        gold: 10,
        level: 3,
        xp: 0,
        xpNext: 4,
        streak: 0,
        board: null,
        bench: null,
        shop: null,
        activeSynergies: null,
        augments: null,
        ready: false,
        eliminated: false,
        rank: 0,
        rewardDust: 0,
        rewardScore: 0,
      },
    } as unknown as battleApi.TftLobbyView;

    const norm = normalizeTftLobby(raw);
    expect(norm.me?.board).toEqual([]);
    expect(norm.me?.bench).toEqual([]);
    expect(norm.me?.shop).toEqual([]);
    expect(norm.me?.activeSynergies).toEqual([]);
    expect(norm.me?.augments).toEqual([]);
    expect(norm.seats[0].bench).toEqual([]);
  });

  it('leaveFinished clears lobby synchronously and sends leave action', () => {
    useTftStore.setState({
      lobby: {
        matchId: 'tft-finish-1',
        mode: 'free',
        stage: 3,
        phase: 'finished',
        deadline: 1000,
        serverNow: 900,
        youSeat: 0,
        seats: [],
        finished: true,
      },
    });
    useTftStore.getState().leaveFinished();
    expect(useTftStore.getState().lobby).toBeNull();
    expect(battleApi.sendTftAction).toHaveBeenCalledWith({
      matchId: 'tft-finish-1',
      action: 'leave',
    });
  });

  it('provides custom SVG visual metadata for all 19 synergies', () => {
    expect(SYNERGIES.length).toBeGreaterThanOrEqual(13);
    expect(Object.keys(SYNERGY_VISUAL).length).toBeGreaterThanOrEqual(19);
    for (const s of SYNERGIES) {
      expect(SYNERGY_VISUAL[s.id]).toBeDefined();
      expect(SYNERGY_VISUAL[s.id].label.length).toBeGreaterThan(0);
      expect(SYNERGY_VISUAL[s.id].path.length).toBeGreaterThan(5);
    }
  });

  it('computes scaled unit power and rarity/star passive labels', () => {
    expect(computeUnitPower('N', 1)).toBe(10);
    expect(computeUnitPower('UR', 1)).toBe(60);
    expect(computeUnitPower('UR', 2)).toBe(108);
    expect(computeUnitPower('UR', 3)).toBe(192);
    expect(rarityPassiveLabel('UR', 3)).toContain('三星');
    expect(rarityPassiveLabel('UR', 1)).toContain('免错');
    expect(rarityPassiveLabel('SSR', 1)).toContain('暴击');
    expect(rarityPassiveLabel('N', 1)).toBeNull();
  });
});
