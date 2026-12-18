// 场景热点坐标：相对坐标 (0–1，左上原点)，竖屏/横屏分列，按 caizong-v1 背景图实测标定。
export type SceneName = 'yard' | 'indoor';

export type HotspotKind =
  | 'album'
  | 'pack'
  | 'wall'
  | 'build'
  | 'window'
  | 'door'
  | 'mailbox'
  | 'garden'
  | 'table'
  | 'waterfall'
  | 'pond'
  | 'plant'
  | 'bamboo'
  | 'bed'
  | 'lamp'
  | 'cabinet'
  | 'stove'
  | 'mirror'
  | 'screen'
  | 'pool'
  | 'ladder';

export interface Coord {
  x: number;
  y: number;
}

export interface HotspotDef {
  kind: HotspotKind;
  /** 竖屏相对坐标 */
  portrait: Coord;
  /** 横屏相对坐标；横屏美术中无此元素时省略 */
  landscape?: Coord;
  label: string;
}

export const HOTSPOTS: Record<SceneName, HotspotDef[]> = {
  yard: [
    { kind: 'door', label: '进小屋', portrait: { x: 0.74, y: 0.42 }, landscape: { x: 0.61, y: 0.39 } },
    { kind: 'mailbox', label: '信箱', portrait: { x: 0.87, y: 0.45 }, landscape: { x: 0.69, y: 0.44 } },
    { kind: 'garden', label: '菜园', portrait: { x: 0.5, y: 0.56 }, landscape: { x: 0.47, y: 0.64 } },
    { kind: 'waterfall', label: '池塘', portrait: { x: 0.22, y: 0.5 }, landscape: { x: 0.31, y: 0.51 } },
    { kind: 'bamboo', label: '竹林', portrait: { x: 0.21, y: 0.34 }, landscape: { x: 0.21, y: 0.34 } },
  ],
  indoor: [
    { kind: 'bed', label: '木床', portrait: { x: 0.2, y: 0.44 }, landscape: { x: 0.32, y: 0.45 } },
    { kind: 'door', label: '去庭院', portrait: { x: 0.74, y: 0.37 }, landscape: { x: 0.65, y: 0.34 } },
    { kind: 'stove', label: '制作便当', portrait: { x: 0.86, y: 0.45 }, landscape: { x: 0.75, y: 0.44 } },
    { kind: 'table', label: '餐桌', portrait: { x: 0.49, y: 0.59 }, landscape: { x: 0.49, y: 0.7 } },
    { kind: 'cabinet', label: '储物柜', portrait: { x: 0.5, y: 0.45 }, landscape: { x: 0.51, y: 0.46 } },
    { kind: 'album', label: '翻阅相册', portrait: { x: 0.2, y: 0.6 }, landscape: { x: 0.32, y: 0.72 } },
    { kind: 'pack', label: '旅行行囊', portrait: { x: 0.81, y: 0.6 }, landscape: { x: 0.69, y: 0.72 } },
    { kind: 'wall', label: '照片墙', portrait: { x: 0.5, y: 0.35 }, landscape: { x: 0.49, y: 0.27 } },
    { kind: 'build', label: '升级小屋', portrait: { x: 0.49, y: 0.29 }, landscape: { x: 0.49, y: 0.16 } },
  ],
};

/** 菜总默认锚点（兜底使用，具体点位由 caizongBehavior.ts 驱动）。 */
export const CHARACTER_ANCHOR = {
  yard: { portrait: { x: 0.44, y: 0.89 }, landscape: { x: 0.5, y: 0.82 }, heightRatio: 0.22 },
  indoor: { portrait: { x: 0.5, y: 0.74 }, landscape: { x: 0.478, y: 0.75 }, heightRatio: 0.21 },
} as const;

export function hotspotAt(scene: SceneName, kind: HotspotKind): HotspotDef | undefined {
  return HOTSPOTS[scene].find((h) => h.kind === kind);
}
