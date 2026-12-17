// 灯箱舞台（/play/hub）轻量状态：画质、聚焦、灯箱内浮层、每日点灯。
// 解锁与进度不在这里另存——由 useStoryStore.progress 实时推导，避免刷新回退。
import { create } from 'zustand';
import {
  HUB_STAGE_ACT1,
  loadDailyLanterns,
  saveDailyLanterns,
  type HubActNumber,
  type HubQuality,
  type HubQualityOverride,
} from '@/data/hub';

const QUALITY_KEY = 'fz_hub_quality';
const SEEN_KEY = 'fz_hub_seen';

function safeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function readQualityOverride(): HubQualityOverride {
  const storage = safeStorage();
  if (!storage) return 'auto';
  try {
    const raw = storage.getItem(QUALITY_KEY);
    if (raw === 'high' || raw === 'medium' || raw === 'low' || raw === 'auto') return raw;
  } catch {
    /* ignore */
  }
  return 'auto';
}

function writeQualityOverride(value: HubQualityOverride): void {
  try {
    safeStorage()?.setItem(QUALITY_KEY, value);
  } catch {
    /* ignore */
  }
}

function readSeen(): boolean {
  try {
    return safeStorage()?.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSeen(): void {
  try {
    safeStorage()?.setItem(SEEN_KEY, '1');
  } catch {
    /* ignore */
  }
}

export interface HubState {
  activeAct: HubActNumber;
  /** 当前聚焦的热点/灯笼节点 id */
  focusNodeId: string | null;
  hoveredNodeId: string | null;
  qualityOverride: HubQualityOverride;
  resolvedQuality: HubQuality;
  /** 每次重播展卷 +1，StageScene 监听它重跑 uReveal */
  revealSeq: number;
  /** 本轮 uReveal 是否已结束（仅影响舞台表现，持久化的是 introSeen） */
  revealDone: boolean;
  introSeen: boolean;
  /** 灯箱内浮层：藏卡卷册 */
  sheet: 'collection' | null;
  divinationOpen: boolean;
  lanternsLit: string[];
  toast: string | null;

  setActiveAct: (act: HubActNumber) => void;
  setFocusNodeId: (id: string | null) => void;
  setHoveredNodeId: (id: string | null) => void;
  setQualityOverride: (quality: HubQualityOverride) => void;
  setResolvedQuality: (quality: HubQuality) => void;
  replayReveal: () => void;
  finishReveal: () => void;
  setSheet: (sheet: 'collection' | null) => void;
  setDivinationOpen: (open: boolean) => void;
  toggleLantern: (id: string) => void;
  setToast: (toast: string | null) => void;
  resetTransient: () => void;
}

export const useHubStore = create<HubState>((set) => ({
  activeAct: 1,
  focusNodeId: null,
  hoveredNodeId: null,
  qualityOverride: readQualityOverride(),
  resolvedQuality: 'high',
  revealSeq: 0,
  revealDone: readSeen(),
  introSeen: readSeen(),
  sheet: null,
  divinationOpen: false,
  lanternsLit: loadDailyLanterns(),
  toast: null,

  setActiveAct: (activeAct) => set({ activeAct, focusNodeId: null }),
  // 聚焦新节点时收起浮层；清空聚焦（null）时保留刚打开的内嵌浮层（藏卡/圣杯）。
  setFocusNodeId: (focusNodeId) =>
    set((state) => ({
      focusNodeId,
      sheet: focusNodeId ? null : state.sheet,
      divinationOpen: focusNodeId ? false : state.divinationOpen,
    })),
  setHoveredNodeId: (hoveredNodeId) => set({ hoveredNodeId }),
  setQualityOverride: (qualityOverride) => {
    writeQualityOverride(qualityOverride);
    set({ qualityOverride });
  },
  setResolvedQuality: (resolvedQuality) => set({ resolvedQuality }),
  replayReveal: () => set((state) => ({ revealSeq: state.revealSeq + 1, revealDone: false })),
  finishReveal: () => {
    writeSeen();
    set({ revealDone: true, introSeen: true });
  },
  setSheet: (sheet) => set({ sheet }),
  setDivinationOpen: (divinationOpen) => set({ divinationOpen }),
  toggleLantern: (id) =>
    set((state) => {
      const valid = HUB_STAGE_ACT1.lanterns.some((lantern) => lantern.id === id);
      if (!valid) return state;
      const next = state.lanternsLit.includes(id)
        ? state.lanternsLit.filter((item) => item !== id)
        : [...state.lanternsLit, id];
      saveDailyLanterns(next);
      return { lanternsLit: next };
    }),
  setToast: (toast) => set({ toast }),
  resetTransient: () => set({ focusNodeId: null, sheet: null, divinationOpen: false, toast: null }),
}));
