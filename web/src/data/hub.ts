// 「榕城灯箱 · 立体长卷」数据与纯逻辑（不依赖 React / three，便于单测）。
// Phase 1 纵切片只完整实现 act1；其余四幕提供卷签元数据用于锁定态展示。
import type { StoryFile, StoryProgress, StoryUnlockKey, UserCard } from '@/types';

export type HubActNumber = 1 | 2 | 3 | 4 | 5;
export type HubOrientation = 'landscape' | 'portrait';
export type HubQuality = 'high' | 'medium' | 'low';
export type HubQualityOverride = HubQuality | 'auto';

/** 画心归一化坐标：u 从左到右 0..1，v 从上到下 0..1。 */
export interface HubAnchor {
  u: number;
  v: number;
}

/** 横屏 / 竖屏各一套画心锚点（热点精准对齐硬要求）。 */
export interface HubAnchorPair {
  landscape: HubAnchor;
  portrait: HubAnchor;
}

export type HubHotspotKind = 'packs' | 'collection' | 'divination';

export interface HubHotspot {
  id: string;
  kind: HubHotspotKind;
  /** 印章单字 */
  glyph: string;
  label: string;
  hint: string;
  anchor: HubAnchorPair;
  /** 聚焦卡片的主按钮行为 */
  action: 'navigate' | 'open-collection' | 'open-divination';
  route?: string;
  /** 需要已解锁的功能键（来自 resolveUnlocks）；缺省表示始终可用 */
  requires?: StoryUnlockKey;
  badgeKey?: 'packs' | 'collection' | 'divination';
}

export interface HubLanternDef {
  id: string;
  label: string;
  anchor: HubAnchorPair;
}

export interface HubPalette {
  haze: string;
  tint: string;
  glow: string;
  gold: string;
  paper: string;
}

export interface HubStageConfig {
  act: HubActNumber;
  id: string;
  title: string;
  landmark: string;
  summary: string;
  art: Record<HubOrientation, string>;
  poster: Record<HubOrientation, string>;
  depth: Record<HubOrientation, string>;
  palette: HubPalette;
  hotspots: HubHotspot[];
  lanterns: HubLanternDef[];
}

export interface HubScrollEntry {
  act: HubActNumber;
  id: string;
  title: string;
  landmark: string;
  subtitle: string;
  implemented: boolean;
}

/** 五幕卷签（卷轴索引）元数据；act1 已实现，其余为锁定占位。 */
export const HUB_SCROLL: HubScrollEntry[] = [
  { act: 1, id: 'act1', title: '第一幕 · 巷口接卷', landmark: '三坊七巷', subtitle: '牌坊灯笼 · 启卷卡包', implemented: true },
  { act: 2, id: 'act2', title: '第二幕 · 残页生隙', landmark: '上下杭', subtitle: '古桥骑楼 · 坊市商行', implemented: false },
  { act: 3, id: 'act3', title: '第三幕 · 守候时刻', landmark: '烟台山', subtitle: '红砖洋楼 · 闽都舆图', implemented: false },
  { act: 4, id: 'act4', title: '第四幕 · 砚上论剑', landmark: '乌塔', subtitle: '石塔砚台 · 灵犀对弈', implemented: false },
  { act: 5, id: 'act5', title: '第五幕 · 小店有客', landmark: '中洲岛小店', subtitle: '江心暖窗 · 修行养成', implemented: false },
];

/**
 * 第一幕完整配置。热点/灯笼锚点分别给出横屏与竖屏两套画心局部坐标，
 * 由舞台每帧把画心锚点投影到屏幕，DOM 热点层不随宽高比或视差漂移。
 */
export const HUB_STAGE_ACT1: HubStageConfig = {
  act: 1,
  id: 'act1',
  title: '第一幕 · 巷口接卷',
  landmark: '三坊七巷',
  summary: '傍晚巷口，灯暖，茉莉花香。',
  art: {
    landscape: '/assets/story/bg/act1-bg-landscape.webp',
    portrait: '/assets/story/bg/act1-bg-portrait.webp',
  },
  poster: {
    landscape: '/assets/hub/poster/act1-landscape.webp',
    portrait: '/assets/hub/poster/act1-portrait.webp',
  },
  depth: {
    landscape: '/assets/hub/depth/act1-landscape-depth.webp',
    portrait: '/assets/hub/depth/act1-portrait-depth.webp',
  },
  palette: {
    haze: '#f3c7a0',
    tint: '#ffe9d4',
    glow: '#ffb45e',
    gold: '#d8b25a',
    paper: '#efe3cf',
  },
  hotspots: [
    {
      id: 'packs',
      kind: 'packs',
      glyph: '包',
      label: '牌坊灯下 · 开卡包',
      hint: '巷口的灯已经亮了，拆一包今日的手气。',
      anchor: { landscape: { u: 0.5, v: 0.585 }, portrait: { u: 0.5, v: 0.66 } },
      action: 'navigate',
      route: '/play/packs',
      requires: 'open',
      badgeKey: 'packs',
    },
    {
      id: 'collection',
      kind: 'collection',
      glyph: '册',
      label: '檐下卷册 · 藏卡阁',
      hint: '把收到的卡牌收进卷册里，慢慢翻看。',
      anchor: { landscape: { u: 0.18, v: 0.585 }, portrait: { u: 0.23, v: 0.75 } },
      action: 'open-collection',
      route: '/play/collection',
      requires: 'collection',
      badgeKey: 'collection',
    },
    {
      id: 'divination',
      kind: 'divination',
      glyph: '签',
      label: '巷口祈福 · 掷圣杯',
      hint: '每日一掷，问一问今天的运道。',
      anchor: { landscape: { u: 0.5, v: 0.4 }, portrait: { u: 0.5, v: 0.4 } },
      action: 'open-divination',
      badgeKey: 'divination',
    },
  ],
  lanterns: [
    {
      id: 'lantern-1',
      label: '檐下悬灯',
      anchor: { landscape: { u: 0.13, v: 0.57 }, portrait: { u: 0.735, v: 0.34 } },
    },
    {
      id: 'lantern-2',
      label: '牌坊右灯',
      anchor: { landscape: { u: 0.77, v: 0.57 }, portrait: { u: 0.185, v: 0.65 } },
    },
    {
      id: 'lantern-3',
      label: '右檐灯',
      anchor: { landscape: { u: 0.875, v: 0.53 }, portrait: { u: 0.82, v: 0.64 } },
    },
  ],
};

export const TOTAL_CARDS = 63;

// ---------------- 舞台镜头/画心布局常量（纯数学，便于单测） ----------------
/** 长焦压缩视场，避免广角空旷感。 */
export const STAGE_CAM_FOV = 28;
export const STAGE_CAM_DIST = 18;
/** 画心绘制 1.04× overscan：深度位移/指针视差时不露黑边。 */
export const STAGE_PLATE_OVERSCAN = 1.04;
/** Depth Map 驱动的最大 Z 位移：±0.25 世界单位。 */
export const PLATE_DEPTH_AMP = 0.5;
/** 可交互灯笼固定最前层（画心最前 0.25，灯笼本体半径 ~0.29 → 仍有 ~0.31 安全间距）。 */
export const PLATE_LANTERN_Z = 0.85;

export function computeStageLayout(
  aspect: number,
  orientation: HubOrientation,
): { plateW: number; plateH: number; cover: number } {
  const safeAspect = Math.max(0.2, aspect);
  const visibleH = 2 * STAGE_CAM_DIST * Math.tan((STAGE_CAM_FOV * Math.PI) / 360);
  const visibleW = visibleH * safeAspect;
  const baseW = orientation === 'landscape' ? 16 : 9;
  const baseH = orientation === 'landscape' ? 9 : 16;
  const cover = Math.max(visibleW / baseW, visibleH / baseH) * STAGE_PLATE_OVERSCAN;
  return { plateW: baseW * cover, plateH: baseH * cover, cover };
}

export function anchorFor(pair: HubAnchorPair, orientation: HubOrientation): HubAnchor {
  return pair[orientation];
}

/** 画心归一化锚点 → 世界坐标（画心位于 z=0 平面，中心为原点）。 */
export function anchorToWorld(anchor: HubAnchor, plateW: number, plateH: number): [number, number, number] {
  return [(anchor.u - 0.5) * plateW, (0.5 - anchor.v) * plateH, 0];
}

export function isHotspotUnlocked(hotspot: Pick<HubHotspot, 'requires'>, unlocks: StoryUnlockKey[]): boolean {
  return !hotspot.requires || unlocks.includes(hotspot.requires);
}

/**
 * 已解锁幕：由服务端权威的剧情进度推导（跳过全开；从未进入只有第一幕）。
 * 本地不再单独维护 unlockedActs 内存数组，刷新/换设备都一致。
 */
export function deriveUnlockedActs(
  file: StoryFile | null,
  progress: StoryProgress | null | undefined,
): HubActNumber[] {
  if (!file || file.acts.length === 0) return [1];
  const all = file.acts
    .map((act) => act.no)
    .filter((no): no is HubActNumber => no >= 1 && no <= 5)
    .sort((a, b) => a - b);
  if (all.length === 0) return [1];
  if (!progress) return [1];
  if (progress.skipped) return all;
  const index = file.acts.findIndex((act) => act.id === progress.actId);
  if (index < 0) return [1];
  const unlocked = file.acts
    .slice(0, index + 1)
    .map((act) => act.no)
    .filter((no): no is HubActNumber => no >= 1 && no <= 5);
  return unlocked.length > 0 ? unlocked : [1];
}

export interface HubQualityEnv {
  reducedMotion: boolean;
  webgl: boolean;
  coarsePointer: boolean;
  saveData?: boolean;
  deviceMemory?: number;
  hardwareConcurrency?: number;
}

/**
 * 画质分级：WebGL 不可用或 reduced-motion → low（纯 2D 静态）；
 * 移动/触屏 → medium；低内存/省流量 → low/medium；桌面 → high。
 * 手动覆盖（override）在设备能力允许时生效。
 */
export function resolveHubQuality(override: HubQualityOverride, env: HubQualityEnv): HubQuality {
  if (!env.webgl || env.reducedMotion) return 'low';
  if (override !== 'auto') return override;
  const weak =
    Boolean(env.saveData) ||
    (typeof env.deviceMemory === 'number' && env.deviceMemory > 0 && env.deviceMemory <= 2) ||
    (typeof env.hardwareConcurrency === 'number' && env.hardwareConcurrency > 0 && env.hardwareConcurrency <= 2);
  if (weak) return env.coarsePointer ? 'low' : 'medium';
  if (env.coarsePointer) return 'medium';
  return 'high';
}

/** 检测浏览器是否可用 WebGL（用于降级判定）。 */
export function detectWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export interface HubEnvSnapshot extends HubQualityEnv {
  dpr?: number;
}

export function readHubEnv(): HubEnvSnapshot {
  if (typeof window === 'undefined') {
    return { reducedMotion: false, webgl: false, coarsePointer: false };
  }
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return {
    reducedMotion: Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    webgl: detectWebGL(),
    coarsePointer: Boolean(window.matchMedia?.('(pointer: coarse)').matches),
    saveData: Boolean(nav.connection?.saveData),
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    hardwareConcurrency: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined,
    dpr: window.devicePixelRatio || 1,
  };
}

// ---------------- 每日点灯（灯箱内不跳页互动，本地按天持久化） ----------------

export const HUB_LANTERNS_STORAGE_KEY = 'fz_hub_lanterns';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function localDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDailyLanterns(raw: string | null, today: string, validIds: string[]): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { date?: unknown; ids?: unknown };
    if (parsed.date !== today || !Array.isArray(parsed.ids)) return [];
    return parsed.ids.filter((id): id is string => typeof id === 'string' && validIds.includes(id));
  } catch {
    return [];
  }
}

export function loadDailyLanterns(
  storage: StorageLike | null = defaultStorage(),
  now: Date = new Date(),
  validIds: string[] = HUB_STAGE_ACT1.lanterns.map((l) => l.id),
): string[] {
  if (!storage) return [];
  try {
    return parseDailyLanterns(storage.getItem(HUB_LANTERNS_STORAGE_KEY), localDateKey(now), validIds);
  } catch {
    return [];
  }
}

export function saveDailyLanterns(
  ids: string[],
  storage: StorageLike | null = defaultStorage(),
  now: Date = new Date(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      HUB_LANTERNS_STORAGE_KEY,
      JSON.stringify({ date: localDateKey(now), ids }),
    );
  } catch {
    // 隐私模式 / 配额不足时静默忽略
  }
}

// ---------------- 收集展示摘要（灯箱内藏卡浮层用） ----------------

export interface CollectionSummary {
  unique: number;
  total: number;
  byCard: Array<{ cardDefId: string; count: number }>;
}

export function summarizeCollection(cards: Pick<UserCard, 'cardDefId' | 'count'>[]): CollectionSummary {
  const map = new Map<string, number>();
  for (const card of cards) {
    const add = typeof card.count === 'number' && card.count > 0 ? card.count : 1;
    map.set(card.cardDefId, (map.get(card.cardDefId) ?? 0) + add);
  }
  const byCard = [...map.entries()]
    .map(([cardDefId, count]) => ({ cardDefId, count }))
    .sort((a, b) => b.count - a.count);
  return { unique: map.size, total: byCard.reduce((sum, item) => sum + item.count, 0), byCard };
}

/** 五幕解锁文案（锁定的卷签点击时提示）。 */
export function lockedActHint(act: HubActNumber): string {
  if (act <= 1) return '';
  return `完成第${act - 1}幕剧情后开启`;
}
