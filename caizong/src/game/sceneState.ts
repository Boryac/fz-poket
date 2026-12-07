// 场景状态：当前场景（yard/indoor）与菜总实时行为/点位/朝向/表情（纯表现层，不进 SaveData）。
import { create } from 'zustand';
import type { Coord } from './sceneCoords';
import { pickNextSpot, SPOT_BY_ID, type BehaviorSpot } from './caizongBehavior';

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
  | 'walk_front'
  | 'walk_side'
  | 'walk_out'
  | 'return';

export type EmoteKind = 'heart' | 'music' | 'sparkle' | 'zzz' | 'steam';

export interface SceneState {
  scene: SceneName;
  action: CharacterAction;
  spotId: string | null;
  /** 庭院散步时覆盖的归一化坐标；为空时使用 spotId 对应坐标 */
  customPos: Coord | null;
  facing: 'left' | 'right';
  /** 角色头顶轻盈视觉符号气泡（非长文本） */
  emote: EmoteKind | null;
  /** 点击逗一逗触发的 Q 弹动画版本号 */
  pokeSeq: number;
  /** 一次性动画 / 散步定时器 */
  settleTimer: number | null;
  emoteTimer: number | null;

  setScene: (scene: SceneName) => void;
  setAction: (action: CharacterAction) => void;
  applySpot: (spot: BehaviorSpot) => void;
  startStroll: (to: Coord, fromX: number, durationMs?: number) => void;
  triggerPoke: () => void;
  playOnce: (action: 'return') => void;
  beginWalk: () => void;
  settleWalk: () => void;
}

function initialSpotFor(scene: SceneName): BehaviorSpot {
  return pickNextSpot(scene, new Date().getHours(), null);
}

const initYardSpot = initialSpotFor('yard');

export const useScene = create<SceneState>()((set, get) => ({
  scene: 'yard',
  action: initYardSpot.action,
  spotId: initYardSpot.id,
  customPos: null,
  facing: 'right',
  emote: initYardSpot.emote ?? null,
  pokeSeq: 0,
  settleTimer: null,
  emoteTimer: null,

  setScene: (scene) => {
    const { settleTimer, emoteTimer } = get();
    if (settleTimer) window.clearTimeout(settleTimer);
    if (emoteTimer) window.clearTimeout(emoteTimer);
    const spot = initialSpotFor(scene);
    set({
      scene,
      spotId: spot.id,
      action: spot.action,
      customPos: null,
      facing: 'right',
      emote: spot.emote ?? null,
      settleTimer: null,
      emoteTimer: null,
    });
  },

  setAction: (action) => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    set({ action, settleTimer: null });
  },

  applySpot: (spot) => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    set({
      spotId: spot.id,
      action: spot.action,
      customPos: null,
      emote: spot.emote ?? null,
      settleTimer: null,
    });
  },

  startStroll: (to, fromX, durationMs = 4200) => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    const facing: 'left' | 'right' = to.x < fromX ? 'left' : 'right';
    const timer = window.setTimeout(() => {
      // 走到目标后站定张望片刻，保持自然停顿
      set({ action: 'idle', settleTimer: null });
    }, durationMs);
    set({
      action: 'walk_side',
      customPos: to,
      facing,
      emote: null,
      settleTimer: timer,
    });
  },

  triggerPoke: () => {
    const { emoteTimer, pokeSeq, action, spotId } = get();
    if (emoteTimer) window.clearTimeout(emoteTimer);
    const pool: EmoteKind[] = ['heart', 'music', 'sparkle'];
    const nextEmote = pool[pokeSeq % pool.length];
    const timer = window.setTimeout(() => {
      const base = get().spotId ? SPOT_BY_ID.get(get().spotId!) : null;
      set({ emote: base?.emote ?? null, emoteTimer: null });
    }, 2200);
    // 睡着被轻拍一下保留可爱 Zzz→♥ 反馈，醒着轻跳
    set({
      pokeSeq: pokeSeq + 1,
      emote: nextEmote,
      emoteTimer: timer,
      action: action === 'sleep' ? 'sleep' : action,
      spotId,
    });
  },

  playOnce: (action) => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    const timer = window.setTimeout(() => {
      const spot = initialSpotFor(get().scene);
      set({
        action: spot.action,
        spotId: spot.id,
        customPos: null,
        emote: spot.emote ?? null,
        settleTimer: null,
      });
    }, 3200);
    set({ action, emote: 'sparkle', settleTimer: timer });
  },

  beginWalk: () => {
    const prev = get().settleTimer;
    if (prev) window.clearTimeout(prev);
    set({ action: 'walk_out', emote: null, settleTimer: null });
  },

  settleWalk: () => {
    const spot = initialSpotFor(get().scene);
    set({ action: spot.action, spotId: spot.id, customPos: null, emote: spot.emote ?? null, settleTimer: null });
  },
}));
