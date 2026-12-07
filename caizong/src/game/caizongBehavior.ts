// 菜总自主起居与场景融入配置：
// 将动作、精确脚底锚点（竖/横屏分离）、透视宽比、影子规则与视觉符号绑定，
// 避免角色永远僵立在画面中央或悬空踩在泥地/桌子上。
import type { CharacterAction, EmoteKind, SceneName } from './sceneState';
import type { Coord, HotspotKind } from './sceneCoords';

export interface BehaviorSpot {
  id: string;
  scene: SceneName;
  action: CharacterAction;
  portrait: Coord;
  landscape: Coord;
  /** 相对场景画框宽度的百分比，随透视深度缩放 */
  portraitWidth: number;
  landscapeWidth: number;
  /** 躺床、水边、洗脸等自带底面或贴合家具的动作隐藏立影 */
  hideShadow?: boolean;
  /** 可选常驻环境小符号（用图形表达状态，替代冗长文案） */
  emote?: EmoteKind;
  /** 时段偏好权重 */
  weight: (hour: number) => number;
}

export const BEHAVIOR_SPOTS: BehaviorSpot[] = [
  // ---------------- 庭院 ----------------
  {
    id: 'yard_stroll_center',
    scene: 'yard',
    action: 'idle',
    portrait: { x: 0.44, y: 0.89 },
    landscape: { x: 0.50, y: 0.82 },
    portraitWidth: 22,
    landscapeWidth: 16,
    weight: (h) => (h >= 7 && h < 21 ? 1.4 : 0.6),
  },
  {
    id: 'yard_clover',
    scene: 'yard',
    action: 'collect_clover',
    portrait: { x: 0.65, y: 0.84 },
    landscape: { x: 0.66, y: 0.74 },
    portraitWidth: 21,
    landscapeWidth: 15.5,
    emote: 'sparkle',
    weight: (h) => (h >= 6 && h < 19 ? 2.2 : 0.5),
  },
  {
    id: 'yard_water_plant',
    scene: 'yard',
    action: 'water_plant',
    portrait: { x: 0.30, y: 0.86 },
    landscape: { x: 0.35, y: 0.77 },
    portraitWidth: 21,
    landscapeWidth: 15.5,
    weight: (h) => (h >= 6 && h < 18 ? 1.8 : 0.4),
  },
  {
    id: 'yard_pond',
    scene: 'yard',
    action: 'pond',
    portrait: { x: 0.24, y: 0.57 },
    landscape: { x: 0.24, y: 0.77 },
    portraitWidth: 19,
    landscapeWidth: 15,
    hideShadow: true,
    emote: 'music',
    weight: (h) => (h >= 10 && h < 22 ? 1.6 : 0.8),
  },
  {
    id: 'yard_door_pack',
    scene: 'yard',
    action: 'pack',
    portrait: { x: 0.74, y: 0.56 },
    landscape: { x: 0.76, y: 0.68 },
    portraitWidth: 18,
    landscapeWidth: 14.5,
    weight: () => 1.0,
  },

  // ---------------- 小屋（室内） ----------------
  {
    id: 'indoor_bed_sleep',
    scene: 'indoor',
    action: 'sleep',
    portrait: { x: 0.31, y: 0.38 },
    landscape: { x: 0.35, y: 0.39 },
    portraitWidth: 17,
    landscapeWidth: 13,
    hideShadow: true,
    emote: 'zzz',
    weight: (h) => (h >= 22 || h < 7 ? 4.5 : 1.0),
  },
  {
    id: 'indoor_table_read',
    scene: 'indoor',
    action: 'read',
    portrait: { x: 0.50, y: 0.74 },
    landscape: { x: 0.478, y: 0.75 },
    portraitWidth: 21,
    landscapeWidth: 15.5,
    emote: 'music',
    weight: (h) => (h >= 8 && h < 23 ? 2.2 : 0.8),
  },
  {
    id: 'indoor_table_write',
    scene: 'indoor',
    action: 'write',
    portrait: { x: 0.49, y: 0.74 },
    landscape: { x: 0.478, y: 0.75 },
    portraitWidth: 21,
    landscapeWidth: 15.5,
    weight: (h) => (h >= 12 && h < 23 ? 2.0 : 0.6),
  },
  {
    id: 'indoor_table_eat',
    scene: 'indoor',
    action: 'eat',
    portrait: { x: 0.50, y: 0.74 },
    landscape: { x: 0.478, y: 0.75 },
    portraitWidth: 21,
    landscapeWidth: 15.5,
    emote: 'heart',
    weight: (h) => ((h >= 7 && h < 9) || (h >= 11 && h < 14) || (h >= 17 && h < 20) ? 3.2 : 1.0),
  },
  {
    id: 'indoor_stove',
    scene: 'indoor',
    action: 'wait_stove',
    portrait: { x: 0.27, y: 0.63 },
    landscape: { x: 0.32, y: 0.65 },
    portraitWidth: 19,
    landscapeWidth: 14.5,
    emote: 'steam',
    weight: (h) => ((h >= 11 && h < 14) || (h >= 17 && h < 20) ? 2.5 : 0.9),
  },
  {
    id: 'indoor_mirror',
    scene: 'indoor',
    action: 'groom',
    portrait: { x: 0.22, y: 0.78 },
    landscape: { x: 0.275, y: 0.79 },
    portraitWidth: 20,
    landscapeWidth: 15,
    emote: 'sparkle',
    weight: (h) => (h >= 7 && h < 12 ? 2.0 : 0.8),
  },
  {
    id: 'indoor_pool_wash',
    scene: 'indoor',
    action: 'wash',
    portrait: { x: 0.38, y: 0.87 },
    landscape: { x: 0.38, y: 0.87 },
    portraitWidth: 21,
    landscapeWidth: 15.5,
    hideShadow: true,
    weight: (h) => (h >= 6 && h < 11 ? 2.2 : 0.8),
  },
  {
    id: 'indoor_pack',
    scene: 'indoor',
    action: 'pack',
    portrait: { x: 0.56, y: 0.77 },
    landscape: { x: 0.545, y: 0.76 },
    portraitWidth: 21,
    landscapeWidth: 15.5,
    weight: () => 1.3,
  },
];

export const SPOT_BY_ID = new Map(BEHAVIOR_SPOTS.map((s) => [s.id, s]));

/** 庭院散步小路巡游点（水平移动 + 方向翻转） */
export const YARD_STROLL_WAYPOINTS: Record<'portrait' | 'landscape', Coord[]> = {
  portrait: [
    { x: 0.26, y: 0.89 },
    { x: 0.45, y: 0.90 },
    { x: 0.66, y: 0.87 },
    { x: 0.74, y: 0.56 },
  ],
  landscape: [
    { x: 0.33, y: 0.82 },
    { x: 0.52, y: 0.83 },
    { x: 0.70, y: 0.79 },
    { x: 0.76, y: 0.68 },
  ],
};

/** 门口归来点（trip 到期待领取时站在此处挥手） */
export const RETURN_SPOT: Record<SceneName, { portrait: Coord; landscape: Coord; portraitWidth: number; landscapeWidth: number }> = {
  yard: { portrait: { x: 0.74, y: 0.56 }, landscape: { x: 0.76, y: 0.68 }, portraitWidth: 19, landscapeWidth: 15 },
  indoor: { portrait: { x: 0.46, y: 0.68 }, landscape: { x: 0.45, y: 0.70 }, portraitWidth: 20, landscapeWidth: 15.5 },
};

/** 热点 → 驱动菜总切到对应生活姿态（热点不再弹出长段说明文） */
export function spotForHotspot(scene: SceneName, kind: HotspotKind): BehaviorSpot | null {
  if (scene === 'indoor') {
    if (kind === 'bed') return SPOT_BY_ID.get('indoor_bed_sleep') ?? null;
    if (kind === 'table' || kind === 'lamp') {
      const tableSpots = ['indoor_table_read', 'indoor_table_write', 'indoor_table_eat'];
      const id = tableSpots[Math.floor(Math.random() * tableSpots.length)];
      return SPOT_BY_ID.get(id) ?? null;
    }
    if (kind === 'stove') return SPOT_BY_ID.get('indoor_stove') ?? null;
    if (kind === 'mirror') return SPOT_BY_ID.get('indoor_mirror') ?? null;
    if (kind === 'pool') return SPOT_BY_ID.get('indoor_pool_wash') ?? null;
    if (kind === 'cabinet' || kind === 'screen') return SPOT_BY_ID.get('indoor_pack') ?? null;
  } else {
    if (kind === 'waterfall') return SPOT_BY_ID.get('yard_pond') ?? null;
    if (kind === 'plant') return SPOT_BY_ID.get('yard_water_plant') ?? null;
    if (kind === 'table' || kind === 'bamboo' || kind === 'window') return SPOT_BY_ID.get('yard_clover') ?? null;
  }
  return null;
}

/** 根据场景与时段按权重挑选下一个自主活动（尽量避免连续重复同一项）。 */
export function pickNextSpot(scene: SceneName, hour: number, prevId: string | null, rng = Math.random): BehaviorSpot {
  const candidates = BEHAVIOR_SPOTS.filter((s) => s.scene === scene);
  const pool = candidates.length > 1 && prevId ? candidates.filter((s) => s.id !== prevId) : candidates;
  const weights = pool.map((s) => Math.max(0.1, s.weight(hour)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/** 真实时段 → 环境色温模式（同步给角色融入背景光线） */
export type TimeTint = 'day' | 'dusk' | 'night';

export function timeTintOf(now: number): TimeTint {
  const h = new Date(now).getHours();
  if (h >= 5 && h < 9) return 'dusk';
  if (h >= 9 && h < 18) return 'day';
  if (h >= 18 && h < 20) return 'dusk';
  return 'night';
}
