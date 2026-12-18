import { describe, expect, it } from 'vitest';
import { queueTiming, rematchClosedText, rematchRemainingSec } from '@/pages/BattlePage';

describe('battle rematch helpers', () => {
  it('computes non-negative remaining seconds', () => {
    expect(rematchRemainingSec(undefined, 1000)).toBe(0);
    expect(rematchRemainingSec(1000, 2000)).toBe(0);
    expect(rematchRemainingSec(21500, 1000)).toBe(21);
    expect(rematchRemainingSec(20000, 0)).toBe(20);
  });

  it('maps closed reasons to clear Chinese copy', () => {
    expect(rematchClosedText('declined')).toContain('拒绝');
    expect(rematchClosedText('timeout')).toContain('超时');
    expect(rematchClosedText('left')).toContain('离开');
    expect(rematchClosedText('invalid_stake')).toContain('不足');
    expect(rematchClosedText()).toContain('结束');
  });
});

describe('无人匹配计时', () => {
  it('未收到排队事件或服务端时间超前时仍推进', () => {
    expect(queueTiming(11500, 10000)).toEqual({ wait: 1, aiProgress: 5 });
    expect(queueTiming(25000, 10000, 80000)).toEqual({ wait: 15, aiProgress: 50 });
  });
  it('重连沿用更早的入队时间，超时封顶，重新入队清零', () => {
    expect(queueTiming(32000, 31000, 2000)).toEqual({ wait: 30, aiProgress: 100 });
    expect(queueTiming(33000, 33000)).toEqual({ wait: 0, aiProgress: 0 });
  });
});
