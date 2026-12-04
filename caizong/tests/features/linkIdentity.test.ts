import { describe, expect, it } from 'vitest';
import { initialSaveDecision } from '../../src/game/online';

describe('同一账号只有一份存档', () => {
  it('服务端有存档时无条件采用，不再按本地进度分覆盖', () => {
    expect(initialSaveDecision(true, 'main-a', 'main-a')).toBe('hydrate');
    expect(initialSaveDecision(true, 'main-b', 'main-a')).toBe('hydrate');
  });

  it('本地缓存属于另一个主账号时不能写进这家店', () => {
    expect(initialSaveDecision(false, 'main-b', 'main-a')).toBe('reset-upload');
  });

  it('首次进入沿用本机存档', () => {
    expect(initialSaveDecision(false, '', 'main-a')).toBe('upload');
    expect(initialSaveDecision(false, 'main-a', 'main-a')).toBe('upload');
  });
});