// 场景状态：当前场景（yard/indoor）与菜总行为状态。轻量 zustand slice，
// 让 SceneStage / CaizongCharacter / HomeScreen 共享同一份，不进 SaveData（纯表现层）。
import { create } from 'zustand';

export type SceneName = 'yard' | 'indoor';
export type CharacterAction =
  | 'idle'
  | 'eat'
  | 'read'
  | 'write'
  | 'wash'
  | 'water_plant'
  | 'groom'
  | 'collect_clover'
  | 'pack'
  | 'pond'
  | 'sleep'
  | 'wait_stove'
  | 'walk_out'
  | 'return';

export interface SceneState {
  scene: SceneName;
  action: CharacterAction;
  /** walk_out/return 播放结束后回到 idle 的定时器句柄 */
  settleTimer: number | null;
  setScene: (scene: SceneName) => void;
  setAction: (action: CharacterAction) => void;
  /** 播放一次类动画，结束后自动回 idle */
  playOnce: (action: 'return') => void;
  /** 走出门：walk_out 循环播放，直到调用 settleWalk */
  beginWalk: () => void;
  settleWalk: () => void;
}

export const useScene = create<SceneState>()((set, get) => ({
  scene: 'yard',
  action: 'idle',
  settleTimer: null,
  setScene: (scene) => set({ scene }),
  setAction: (action) => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    set({ action, settleTimer: null });
  },
  playOnce: (action) => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    set({ action, settleTimer: null });
    // return 36 帧 × 83ms ≈ 3.0s；留一点余量再切回 idle，避免尾帧跳变。
    const timer = window.setTimeout(() => set({ action: 'idle', settleTimer: null }), 3200);
    set({ settleTimer: timer });
  },
  beginWalk: () => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    set({ action: 'walk_out', settleTimer: null });
  },
  settleWalk: () => {
    set({ action: 'idle', settleTimer: null });
  },
}));
