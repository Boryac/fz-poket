// 明信片墙满格标记与心情日志：随存档持久化，替代旧版 localStorage 标记。
// 清缓存不会重复发放墙满奖励；旧数据由 migrateHomeMarkers 一次性迁移进存档字段。
import type { SaveData } from './types';

/** 旧版 localStorage 键（迁移读取，迁移后删除）。 */
export const WALL_FULL_KEY = 'cz-home-wall-full-granted';
export const MOOD_LOG_KEY = 'cz-home-mood-log';

export interface MoodLogEntry {
  label: string;
  delta: number;
  at: number;
}

/** 墙签名：同一墙配置的稳定标识，用于判断满格奖励是否已发放。 */
export function wallSignature(wall: (string | null)[]): string {
  return wall.map(String).join('|');
}

/** 当前存档的墙满奖励是否已发放（依据存档字段，不依赖本地缓存）。 */
export function wallFullGrantedFor(save: SaveData): boolean {
  return save.wallFullGranted === wallSignature(save.wall ?? []);
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function dropStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* localStorage 不可用时忽略 */
  }
}

/**
 * 把旧版 localStorage 的墙满标记与心情日志迁入存档字段。
 * 幂等：存档已有对应字段时不再迁移；迁移后删除本地键。
 */
export function migrateHomeMarkers(save: SaveData): { save: SaveData; changed: boolean } {
  const next: SaveData = { ...save };
  let changed = false;

  if (next.wallFullGranted === undefined) {
    const sig = readStorage(WALL_FULL_KEY);
    if (sig) {
      next.wallFullGranted = sig;
      changed = true;
    }
    dropStorage(WALL_FULL_KEY);
  }

  if (!Array.isArray(next.moodLog)) {
    const raw = readStorage(MOOD_LOG_KEY);
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          next.moodLog = parsed.filter(
            (e): e is MoodLogEntry =>
              !!e &&
              typeof (e as MoodLogEntry).label === 'string' &&
              typeof (e as MoodLogEntry).delta === 'number' &&
              typeof (e as MoodLogEntry).at === 'number',
          );
          changed = true;
        }
      } catch {
        /* 坏 JSON 不迁移 */
      }
    }
    dropStorage(MOOD_LOG_KEY);
  }

  return { save: next, changed };
}
