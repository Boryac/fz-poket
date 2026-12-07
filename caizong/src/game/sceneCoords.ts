// 场景热点坐标：相对坐标 (0–1，左上原点)，竖屏/横屏分列，按 caizong-v1 背景图实测标定。
export type SceneName = 'yard' | 'indoor';

export type HotspotKind =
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
    { kind: 'door', label: '进小屋', portrait: { x: 0.87, y: 0.45 }, landscape: { x: 0.82, y: 0.54 } },
    { kind: 'mailbox', label: '信箱', portrait: { x: 0.86, y: 0.56 }, landscape: { x: 0.90, y: 0.65 } },
    { kind: 'garden', label: '菜园', portrait: { x: 0.43, y: 0.68 }, landscape: { x: 0.44, y: 0.55 } },
    { kind: 'waterfall', label: '流水', portrait: { x: 0.11, y: 0.49 }, landscape: { x: 0.11, y: 0.63 } },
    { kind: 'table', label: '石桌', portrait: { x: 0.58, y: 0.44 } },
    { kind: 'window', label: '圆窗', portrait: { x: 0.87, y: 0.25 }, landscape: { x: 0.82, y: 0.31 } },
    { kind: 'bamboo', label: '竹林', portrait: { x: 0.16, y: 0.22 }, landscape: { x: 0.12, y: 0.22 } },
  ],
  indoor: [
    { kind: 'bed', label: '木床', portrait: { x: 0.30, y: 0.31 }, landscape: { x: 0.35, y: 0.32 } },
    { kind: 'door', label: '去庭院', portrait: { x: 0.40, y: 0.49 } },
    { kind: 'stove', label: '灶台', portrait: { x: 0.19, y: 0.55 }, landscape: { x: 0.29, y: 0.58 } },
    { kind: 'table', label: '圆桌', portrait: { x: 0.49, y: 0.66 }, landscape: { x: 0.47, y: 0.69 } },
    { kind: 'mirror', label: '镜子', portrait: { x: 0.11, y: 0.70 }, landscape: { x: 0.23, y: 0.73 } },
    { kind: 'pool', label: '小池', portrait: { x: 0.22, y: 0.89 }, landscape: { x: 0.275, y: 0.90 } },
    { kind: 'cabinet', label: '蓝柜', portrait: { x: 0.64, y: 0.45 }, landscape: { x: 0.56, y: 0.50 } },
    { kind: 'screen', label: '屏风', portrait: { x: 0.60, y: 0.86 }, landscape: { x: 0.53, y: 0.88 } },
  ],
};

/** 菜总默认锚点（兜底使用，具体点位由 caizongBehavior.ts 驱动）。 */
export const CHARACTER_ANCHOR = {
  yard: { portrait: { x: 0.44, y: 0.89 }, landscape: { x: 0.50, y: 0.82 }, heightRatio: 0.22 },
  indoor: { portrait: { x: 0.50, y: 0.74 }, landscape: { x: 0.478, y: 0.75 }, heightRatio: 0.21 },
} as const;

export function hotspotAt(scene: SceneName, kind: HotspotKind): HotspotDef | undefined {
  return HOTSPOTS[scene].find((h) => h.kind === kind);
}
