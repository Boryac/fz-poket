import { describe, expect, it } from 'vitest';
import { rematchClosedText, rematchRemainingSec } from '@/pages/BattlePage';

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
