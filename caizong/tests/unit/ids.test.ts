// P1-8：幂等请求号在非安全上下文（http 访问、无 crypto.randomUUID）下不抛错。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRequestId } from '../../src/game/ids';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('newRequestId 安全兜底', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('安全上下文：直接用 crypto.randomUUID 生成 UUID', () => {
    const id = newRequestId();
    expect(id).toMatch(UUID_RE);
  });

  it('无 randomUUID：用 getRandomValues 兜底生成 v4 UUID', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 7 + 3) % 256;
        return arr;
      },
    });
    const id = newRequestId();
    expect(id).toMatch(UUID_RE);
    expect(id[14]).toBe('4'); // version 4
    expect(id[19]).toMatch(/[89ab]/); // variant
  });

  it('getRandomValues 也不可用：时间戳兜底不抛错且满足服务端字符集', () => {
    vi.stubGlobal('crypto', {});
    const id = newRequestId();
    expect(id).toMatch(/^r-[0-9a-z]+-[0-9a-z]+$/);
    expect(id.length).toBeGreaterThanOrEqual(6);
    expect(id.length).toBeLessThanOrEqual(80);
  });
});
