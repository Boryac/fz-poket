// 场景热点坐标：来源「横竖版热点坐标.md」，相对坐标 (0–1，左上原点)。
// portrait 与 landscape 分开，绝不混用；锚点为菜总站立时脚底中心。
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

export interface HotspotDef {
  kind: HotspotKind;
  /** 竖屏相对坐标 */
  portrait: { x: number; y: number };
  /** 横屏相对坐标 */
  landscape: { x: number; y: number };
  label: string;
}

export const HOTSPOTS: Record<SceneName, HotspotDef[]> = {
  yard: [
    { kind: 'window', label: '圆窗', portrait: { x: 0.82, y: 0.22 }, landscape: { x: 0.88, y: 0.22 } },
    { kind: 'door', label: '红门 · 进屋', portrait: { x: 0.84, y: 0.38 }, landscape: { x: 0.88, y: 0.4 } },
    { kind: 'mailbox', label: '信箱', portrait: { x: 0.97, y: 0.45 }, landscape: { x: 0.94, y: 0.48 } },
    { kind: 'table', label: '石桌 · 卷轴', portrait: { x: 0.62, y: 0.38 }, landscape: { x: 0.72, y: 0.38 } },
    { kind: 'waterfall', label: '破缸流水', portrait: { x: 0.08, y: 0.48 }, landscape: { x: 0.06, y: 0.42 } },
    { kind: 'pond', label: '池塘 · 四叶草圃', portrait: { x: 0.5, y: 0.62 }, landscape: { x: 0.5, y: 0.55 } },
    { kind: 'plant', label: '花坛', portrait: { x: 0.1, y: 0.72 }, landscape: { x: 0.12, y: 0.68 } },
    { kind: 'bamboo', label: '竹林', portrait: { x: 0.12, y: 0.18 }, landscape: { x: 0.08, y: 0.25 } },
  ],
  indoor: [
    { kind: 'bed', label: 'loft 床', portrait: { x: 0.5, y: 0.18 }, landscape: { x: 0.5, y: 0.15 } },
    { kind: 'window', label: '圆窗 · 窗光', portrait: { x: 0.62, y: 0.16 }, landscape: { x: 0.62, y: 0.16 } },
    { kind: 'table', label: '圆桌 · 烛台', portrait: { x: 0.5, y: 0.62 }, landscape: { x: 0.5, y: 0.58 } },
    { kind: 'lamp', label: '烛火', portrait: { x: 0.35, y: 0.55 }, landscape: { x: 0.35, y: 0.52 } },
    { kind: 'cabinet', label: '蓝柜', portrait: { x: 0.68, y: 0.45 }, landscape: { x: 0.85, y: 0.42 } },
    { kind: 'stove', label: '灶台', portrait: { x: 0.2, y: 0.55 }, landscape: { x: 0.12, y: 0.52 } },
    { kind: 'mirror', label: '镜子', portrait: { x: 0.12, y: 0.68 }, landscape: { x: 0.08, y: 0.62 } },
    { kind: 'screen', label: '屏风', portrait: { x: 0.65, y: 0.85 }, landscape: { x: 0.72, y: 0.82 } },
    { kind: 'pool', label: '小池', portrait: { x: 0.18, y: 0.88 }, landscape: { x: 0.1, y: 0.82 } },
    { kind: 'door', label: '红门 · 出院子', portrait: { x: 0.2, y: 0.5 }, landscape: { x: 0.15, y: 0.52 } },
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
