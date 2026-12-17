// 灯箱舞台（/play/hub）轻量状态：画质、聚焦、灯箱内浮层、每日点灯。
// 解锁与进度不在这里另存——由 useStoryStore.progress 实时推导，避免刷新回退。
import { create } from 'zustand';
import {
  HUB_STAGE_ACT1,
  loadDailyLanterns,
  saveDailyLanterns,
  type HubQuality,
  type HubQualityOverride,
} from '@/data/hub';

const QUALITY_KEY = 'fz_hub_quality';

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

export interface HubState {
  /** 当前聚焦的热点/灯笼节点 id */
  focusNodeId: string | null;
  qualityOverride: HubQualityOverride;
  resolvedQuality: HubQuality;
  /** 灯箱内浮层：藏卡卷册 */
  sheet: 'collection' | null;
  divinationOpen: boolean;
  lanternsLit: string[];
  toast: string | null;

  setFocusNodeId: (id: string | null) => void;
  setQualityOverride: (quality: HubQualityOverride) => void;
  setResolvedQuality: (quality: HubQuality) => void;
  setSheet: (sheet: 'collection' | null) => void;
  setDivinationOpen: (open: boolean) => void;
  toggleLantern: (id: string) => void;
  setToast: (toast: string | null) => void;
  resetTransient: () => void;
}

export const useHubStore = create<HubState>((set) => ({
  focusNodeId: null,
  qualityOverride: readQualityOverride(),
  resolvedQuality: 'high',
  sheet: null,
  divinationOpen: false,
  lanternsLit: loadDailyLanterns(),
  toast: null,

  // 聚焦新节点时收起浮层；清空聚焦（null）时保留刚打开的内嵌浮层（藏卡/圣杯）。
  setFocusNodeId: (focusNodeId) =>
    set((state) => ({
      focusNodeId,
      sheet: focusNodeId ? null : state.sheet,
      divinationOpen: focusNodeId ? false : state.divinationOpen,
    })),
  setQualityOverride: (qualityOverride) => {
    writeQualityOverride(qualityOverride);
    set({ qualityOverride });
  },
  setResolvedQuality: (resolvedQuality) => set({ resolvedQuality }),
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
