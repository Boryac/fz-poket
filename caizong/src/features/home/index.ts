// home 模块入口：明信片墙收益 + 菜总心情钩子 + 场景插槽 / Sheet / Hub。
// 只写 features/home/**，共享层通过 register* 扩展，不改 store 与屏幕文件。
import { registerHook } from '../../game/featureHooks';
import { registerMods } from '../../game/modifiers';
import { registerSlot, registerHub } from '../slots';
import { useGame } from '../../game/store';
import { wallSignature, wallFullGrantedFor } from '../../game/homeMarkers';
import type { FeatureMods } from '../../game/modifiers';
import { WALL_SLOT_COUNT, MOOD_BASE, MOOD_MAX, MOOD_MIN, advanceMood, moodDelta, wallBonus } from './logic';
import { WallLayer } from './WallLayer';
// Sheet 注册在组件文件底部，必须 import 才会执行
import './WallSheet';
import './MoodSheet';
import './home.css';

const isWallFull = (wall: (string | null)[] | undefined, postcards: string[]): boolean =>
  (wall?.filter((id) => !!id && postcards.includes(id)).length ?? 0) >= WALL_SLOT_COUNT;

// 明信片墙：已陈列张数 → 访客回礼加成（同册 ≥2 再 +5%）。
registerMods('home', (save) => ({
  visitor: { giftFactor: wallBonus(save.wall ?? [], save.postcards) },
}));

// 菜总心情：tick 补算回归；settled 回家 +6；访客喂食 favorite +4 / 普通 +1；访客不满离开 -4。
// 注意：tick 只推进回归值，不覆盖 updatedAt —— updatedAt 是「上次摸头时间」，摸头限频靠它。
// 墙满奖励只发一次，以存档字段 wallFullGranted 为准（清缓存不重复发放）。
registerHook('tick', 'home-mood', (api) => {
  const now = Date.now();
  const timeScale = api.get().timeScale;
  api.transact((cur) => {
    const mood = advanceMood(cur.mood, now, timeScale);
    let value = mood.value;
    let granted = false;
    if (isWallFull(cur.wall, cur.postcards) && !wallFullGrantedFor(cur)) {
      value = Math.min(MOOD_MAX, value + moodDelta('wallFull'));
      granted = true;
    }
    // 数值没变化就不写 store：4 秒一次的 tick 不应触发整页重渲染/存档同步。
    if (value === cur.mood?.value && !granted) return;
    return {
      mood: { value, updatedAt: cur.mood?.updatedAt ?? now },
      ...(granted ? { wallFullGranted: wallSignature(cur.wall ?? []) } : {}),
    };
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
