// home 模块入口：明信片墙收益 + 菜总心情钩子 + 场景插槽 / Sheet / Hub。
// 只写 features/home/**，共享层通过 register* 扩展，不改 store 与屏幕文件。
import { registerHook } from '../../game/featureHooks';
import { registerMods } from '../../game/modifiers';
import { registerSlot, registerHub } from '../slots';
import { useGame } from '../../game/store';
import type { FeatureMods } from '../../game/modifiers';
import { WALL_SLOT_COUNT, MOOD_BASE, MOOD_MAX, MOOD_MIN, advanceMood, moodDelta, wallBonus } from './logic';
import { WallLayer } from './WallLayer';
// Sheet 注册在组件文件底部，必须 import 才会执行
import './WallSheet';
import './MoodSheet';
import './home.css';

/** 明信片墙满格奖励只给一次：记录当前墙上配置，变化后再次给。 */
const WALL_FULL_KEY = 'cz-home-wall-full-granted';
function wallFullGranted(wall: (string | null)[]): boolean {
  try {
    return window.localStorage.getItem(WALL_FULL_KEY) === wall.map(String).join('|');
  } catch {
    return false;
  }
}
function markWallFullGranted(wall: (string | null)[]): void {
  try {
    window.localStorage.setItem(WALL_FULL_KEY, wall.map(String).join('|'));
  } catch {
    /* localStorage 不可用时不重复发放 */
  }
}

const isWallFull = (wall: (string | null)[] | undefined, postcards: string[]): boolean =>
  (wall?.filter((id) => !!id && postcards.includes(id)).length ?? 0) >= WALL_SLOT_COUNT;

// 明信片墙：已陈列张数 → 访客回礼加成（同册 ≥2 再 +5%）。
registerMods('home', (save) => ({
  visitor: { giftFactor: wallBonus(save.wall ?? [], save.postcards) },
}));

// 菜总心情：tick 补算回归；settled 回家 +6；访客喂食 favorite +4 / 普通 +1；访客不满离开 -4。
// 注意：tick 只推进回归值，不覆盖 updatedAt —— updatedAt 是「上次摸头时间」，摸头限频靠它。
registerHook('tick', 'home-mood', (api) => {
  const now = Date.now();
  const timeScale = api.get().timeScale;
  api.transact((cur) => {
    const mood = advanceMood(cur.mood, now, timeScale);
    let value = mood.value;
    if (isWallFull(cur.wall, cur.postcards) && !wallFullGranted(cur.wall ?? [])) {
      value = Math.min(MOOD_MAX, value + moodDelta('wallFull'));
      markWallFullGranted(cur.wall ?? []);
    }
    return { mood: { value, updatedAt: cur.mood?.updatedAt ?? now } };
  });
});

registerHook('settled', 'home-mood', (api) => {
  api.transact((cur) => {
    const m = cur.mood ?? { value: MOOD_BASE, updatedAt: Date.now() };
    return { mood: { value: Math.min(MOOD_MAX, Math.max(MOOD_MIN, m.value + moodDelta('tripSettled'))), updatedAt: m.updatedAt } };
  });
});

registerHook('visitorFeed', 'home-mood', (api, { favorite }) => {
  api.transact((cur) => {
    const m = cur.mood ?? { value: MOOD_BASE, updatedAt: Date.now() };
    return {
      mood: {
        value: Math.min(MOOD_MAX, Math.max(MOOD_MIN, m.value + moodDelta(favorite ? 'feed' : 'feed'))),
        updatedAt: m.updatedAt,
      },
    };
  });
});

registerHook('visitorLeave', 'home-mood', (api, { reason }) => {
  if (reason !== 'displeased') return;
  api.transact((cur) => {
    const m = cur.mood ?? { value: MOOD_BASE, updatedAt: Date.now() };
    return { mood: { value: Math.max(MOOD_MIN, m.value + moodDelta('displeased')), updatedAt: m.updatedAt } };
  });
});

// 心情修正：心情偏离基准时轻微影响稀有度倾斜与 SSR 档权重（±0.2 / ±0.04 封顶）。
registerMods('home-mood', (save): FeatureMods => {
  const value = save.mood?.value ?? MOOD_BASE;
  const tilt = (value - MOOD_BASE) / 200;
  const ssrBias = (value - MOOD_BASE) / 1000;
  return {
    travel: {
      rarityTilt: tilt,
      tierBias: [0, 0, Math.max(-0.2, Math.min(0.2, ssrBias * 2))],
    },
  };
});

// 场景插槽：30 = 明信片墙相框（home-stage 内绝对定位）。
registerSlot('home', 30, WallLayer);

registerHub({ id: 'wall', label: '明信片墙', hint: '挂上墙，访客回礼更丰厚' });
registerHub({ id: 'mood', label: '菜总心情', hint: '摸摸头、喂吃饭，心情往上走' });

export { useGame };
