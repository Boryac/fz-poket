// P1-15：墙满标记与心情日志迁入存档字段；迁移幂等；清缓存不重复发墙满奖励。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MOOD_LOG_KEY,
  WALL_FULL_KEY,
  migrateHomeMarkers,
  wallFullGrantedFor,
  wallSignature,
} from '../../src/game/homeMarkers';
import type { SaveData } from '../../src/game/types';

interface MemStorage {
  map: Map<string, string>;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

function makeStorage(): MemStorage {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function stubWindow(storage: MemStorage): void {
  vi.stubGlobal('window', { localStorage: storage });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('墙满标记与心情日志迁移', () => {
  it('localStorage 标记迁入存档字段并清除本地键', () => {
    const storage = makeStorage();
    storage.setItem(WALL_FULL_KEY, 'a|b|c');
    storage.setItem(MOOD_LOG_KEY, JSON.stringify([{ label: '摸摸头', delta: 3, at: 123 }]));
    stubWindow(storage);

    const { save: migrated, changed } = migrateHomeMarkers({ wall: ['a', 'b', 'c'] } as SaveData);
    expect(changed).toBe(true);
    expect(migrated.wallFullGranted).toBe('a|b|c');
    expect(migrated.moodLog).toEqual([{ label: '摸摸头', delta: 3, at: 123 }]);
    expect(storage.getItem(WALL_FULL_KEY)).toBeNull();
    expect(storage.getItem(MOOD_LOG_KEY)).toBeNull();
  });

  it('迁移幂等：字段已存在时不再迁移', () => {
    const storage = makeStorage();
    storage.setItem(WALL_FULL_KEY, 'old-sig');
    storage.setItem(MOOD_LOG_KEY, JSON.stringify([{ label: '旧', delta: 1, at: 1 }]));
    stubWindow(storage);

    const save = { wall: ['a'], wallFullGranted: 'a', moodLog: [] as SaveData['moodLog'] } as SaveData;
    const { save: migrated, changed } = migrateHomeMarkers(save);
    expect(changed).toBe(false);
    expect(migrated.wallFullGranted).toBe('a');
    expect(migrated.moodLog).toEqual([]);
  });

  it('坏 JSON 心情日志不迁移，不抛错', () => {
    const storage = makeStorage();
    storage.setItem(MOOD_LOG_KEY, '{not-json');
    stubWindow(storage);

    const { save: migrated, changed } = migrateHomeMarkers({} as SaveData);
    expect(changed).toBe(false);
    expect(migrated.moodLog).toBeUndefined();
  });

  it('墙满标记依据存档字段：签名一致视为已发放，清缓存不重复', () => {
    expect(wallFullGrantedFor({ wall: ['a', 'b', 'c'], wallFullGranted: 'a|b|c' } as SaveData)).toBe(true);
    expect(wallFullGrantedFor({ wall: ['a', 'b', 'c'], wallFullGranted: 'x|y|z' } as SaveData)).toBe(false);
    expect(wallFullGrantedFor({ wall: ['a', 'b', 'c'] } as SaveData)).toBe(false);
    expect(wallSignature(['a', null, 'c'])).toBe('a|null|c');
  });
});
