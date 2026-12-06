// 故事模式状态：只存数据与动作，推导全部走 web/src/data/story.ts 的纯函数，便于单测。
// demo 模式下整体旁路（全解锁、不引导），避免演示档被剧情门禁卡住。
import { create } from 'zustand';
import type { StoryFile, StoryProgress, StoryUnlockKey } from '@/types';
import { completeStoryStep, fetchStory, putStoryProgress, skipStory } from '@/api/endpoints';
import { currentTask, deriveUnlocks } from '@/data/story';
import { useGameStore } from './useGameStore';

interface StoryState {
  loaded: boolean;
  loadError: string | null;
  file: StoryFile | null;
  progress: StoryProgress | null;
  /** 最近一次发放的奖励描述，供界面弹提示；读后调用 clearGranted 清空。 */
  granted: string[];

  load: () => Promise<void>;
  hydrate: (progress: StoryProgress | null) => void;
  putPointer: (actId: string, beat: number) => Promise<void>;
  completeStep: (stepId: string) => Promise<boolean>;
  /** 完成当前任务（教练给出的那条线）；服务端核验不通过时静默返回 false。 */
  completeCurrentStep: () => Promise<boolean>;
  skip: () => Promise<void>;
  clearGranted: () => void;
  unlocks: () => StoryUnlockKey[];
}

function describeGranted(list: string[]): string[] {
  return list.filter(Boolean);
}

export const useStoryStore = create<StoryState>((set, get) => ({
  loaded: false,
  loadError: null,
  file: null,
  progress: null,
  granted: [],

  load: async () => {
    if (get().loaded || get().loadError) return;
    if (useGameStore.getState().mode === 'demo') {
      set({ loaded: true });
      return;
    }
    try {
      // 主初始化把 bootstrap 的 story 落进 useGameStore；等它就绪再取，避免读到空值。
      for (let i = 0; i < 60 && !useGameStore.getState().ready; i += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      const file = await fetchStory();
      set({
        file,
        progress: useGameStore.getState().story ?? null,
        loaded: true,
        loadError: null,
      });
    } catch (error) {
      set({
        loaded: true,
        loadError: error instanceof Error ? error.message : '剧情加载失败',
      });
    }
  },

  hydrate: (progress) => set({ progress }),

  putPointer: async (actId, beat) => {
    if (useGameStore.getState().mode === 'demo') return;
    try {
      const result = await putStoryProgress(actId, beat);
      set({ progress: result.story, granted: describeGranted(result.granted) });
      // 入场奖励会改动服务端库存（卡包/尘/碎片/卡牌），刷新主数据让界面立刻可见。
      if (result.granted.length > 0) void useGameStore.getState().reloadData();
    } catch {
      // 位置保存失败不阻断阅读：下次推进再补，不影响剧情推进。
    }
  },

  completeStep: async (stepId) => {
    if (useGameStore.getState().mode === 'demo') return true;
    try {
      const result = await completeStoryStep(stepId);
      set({ progress: result.story, granted: describeGranted(result.granted) });
      if (result.granted.length > 0) void useGameStore.getState().reloadData();
      return true;
    } catch {
      // 服务端核验不通过（还没做到那一步）时保持原状，教练不前进。
      return false;
    }
  },

  completeCurrentStep: async () => {
    const { file, progress } = get();
    if (!file) return false;
    const task = currentTask(file, progress);
    if (!task) return false;
    return get().completeStep(task.step.id);
  },

  skip: async () => {
    if (useGameStore.getState().mode === 'demo') return;
    try {
      const story = await skipStory();
      set({ progress: story, granted: [] });
    } catch {
      /* 跳过失败保持原状 */
    }
  },

  clearGranted: () => set({ granted: [] }),

  unlocks: () => {
    const { file, progress } = get();
    if (!file) return progress?.unlocks ?? [];
    return deriveUnlocks(file, progress);
  },
}));

/** 奖励描述 → 界面文案（供 toast 使用）。 */
export function describeReward(item: string): string {
  if (item.startsWith('pack:')) return '剧情卡包已放入开包页';
  if (item.startsWith('dust:')) return `获得 ${item.slice(5)} 点尘`;
  if (item.startsWith('fragments:')) return `获得 ${item.slice(10)} 个碎片`;
  if (item.startsWith('cards:')) return `获得 ${item.slice(6)} 张卡牌`;
  return '剧情奖励已到账';
}
