import { describe, expect, it, vi, beforeEach } from 'vitest';
import { emitBattleVfx, subscribeBattleVfx, type BattleVfxEvent } from '@/components/battle/BattleVfxCanvas';
import { battleSfx } from '@/components/battle/battleSfx';
import { useGameStore } from '@/store/useGameStore';
import * as battleApi from '@/api/battle';
import { useTftStore } from '@/store/useTftStore';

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
});
