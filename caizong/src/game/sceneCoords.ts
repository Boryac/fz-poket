// 场景热点坐标：相对坐标 (0–1，左上原点)，竖屏/横屏分列，绝不混用。
// 坐标按当前美术素材实测标定（caizong-v1 backgrounds，1080×1920 / 1920×1080）。
// landscape 可省略：该元素在横屏美术中不存在时不渲染热点（避免按钮落在无贴图处）。
export type SceneName = 'yard' | 'indoor';

export type HotspotKind =
  | 'window'
  | 'door'
  | 'mailbox'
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
    { kind: 'window', label: '圆窗', portrait: { x: 0.88, y: 0.24 }, landscape: { x: 0.83, y: 0.31 } },
    { kind: 'door', label: '红门 · 进屋', portrait: { x: 0.89, y: 0.45 }, landscape: { x: 0.82, y: 0.53 } },
    { kind: 'mailbox', label: '信箱', portrait: { x: 0.73, y: 0.45 }, landscape: { x: 0.91, y: 0.64 } },
    // 横屏美术无石桌
    { kind: 'table', label: '石桌 · 卷轴', portrait: { x: 0.60, y: 0.44 } },
    { kind: 'waterfall', label: '破缸流水', portrait: { x: 0.08, y: 0.5 }, landscape: { x: 0.09, y: 0.61 } },
    // 横屏美术无独立池塘（四叶草在破缸内）
    { kind: 'pond', label: '池塘 · 四叶草圃', portrait: { x: 0.28, y: 0.24 } },
    { kind: 'plant', label: '花坛', portrait: { x: 0.44, y: 0.68 }, landscape: { x: 0.42, y: 0.55 } },
    { kind: 'bamboo', label: '竹林', portrait: { x: 0.12, y: 0.21 }, landscape: { x: 0.09, y: 0.22 } },
  ],
  indoor: [
    { kind: 'bed', label: 'loft 床', portrait: { x: 0.3, y: 0.3 }, landscape: { x: 0.31, y: 0.32 } },
    // 横屏美术无圆窗
    { kind: 'window', label: '圆窗 · 窗光', portrait: { x: 0.67, y: 0.18 } },
    { kind: 'table', label: '圆桌 · 烛台', portrait: { x: 0.48, y: 0.66 }, landscape: { x: 0.45, y: 0.69 } },
    { kind: 'lamp', label: '烛火', portrait: { x: 0.74, y: 0.85 }, landscape: { x: 0.65, y: 0.88 } },
    { kind: 'cabinet', label: '蓝柜', portrait: { x: 0.65, y: 0.45 }, landscape: { x: 0.58, y: 0.51 } },
    { kind: 'stove', label: '灶台', portrait: { x: 0.19, y: 0.55 }, landscape: { x: 0.22, y: 0.59 } },
    { kind: 'mirror', label: '镜子', portrait: { x: 0.07, y: 0.69 }, landscape: { x: 0.13, y: 0.73 } },
    { kind: 'screen', label: '屏风', portrait: { x: 0.61, y: 0.87 }, landscape: { x: 0.54, y: 0.89 } },
    { kind: 'pool', label: '小池', portrait: { x: 0.23, y: 0.89 }, landscape: { x: 0.2, y: 0.92 } },
    // 横屏美术为洞窟居所，无门；场景切换走菜单按钮
    { kind: 'door', label: '红门 · 出院子', portrait: { x: 0.4, y: 0.5 } },
  ],
};

/** 菜总锚点（站立时脚底中心）与身高等比例。 */
export const CHARACTER_ANCHOR = {
  yard: { portrait: { x: 0.5, y: 0.72 }, landscape: { x: 0.5, y: 0.7 }, heightRatio: 0.28 },
  indoor: { portrait: { x: 0.5, y: 0.72 }, landscape: { x: 0.5, y: 0.7 }, heightRatio: 0.3 },
} as const;

export function hotspotAt(scene: SceneName, kind: HotspotKind): HotspotDef | undefined {
  return HOTSPOTS[scene].find((h) => h.kind === kind);
}
