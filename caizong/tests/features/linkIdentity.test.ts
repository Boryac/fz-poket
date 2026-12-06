import { describe, expect, it } from 'vitest';
import { initialSaveDecision } from '../../src/game/online';

describe('服务端是唯一存档来源', () => {
  it('服务端有存档时无条件采用', () => {
    expect(initialSaveDecision(true)).toBe('hydrate');
  });

  it('服务端没有存档时上传初始空档，不再读取本地缓存', () => {
    expect(initialSaveDecision(false)).toBe('upload');
  });
});
