import { create } from 'zustand';

export type DioramaMode = 'intro' | 'story' | 'hub' | 'background';
export type ActNumber = 1 | 2 | 3 | 4 | 5;
export type DioramaQuality = 'high' | 'medium';

export interface ActPreset {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  sunPos: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  ambientColor: string;
  ambientIntensity: number;
  fogColor: string;
  fogDensity: number;
  waterTint: string;
}

export interface LandmarkMeta {
  id: string;
  act: ActNumber;
  name: string;
  subtitle: string;
  modelUrl: string;
  position: [number, number, number];
  targetScale: number;
  route: string;
  focusPos: [number, number, number];
  focusTarget: [number, number, number];
}

export interface DioramaFocusTarget {
  position: [number, number, number];
  target: [number, number, number];
}

export const ACT_PRESETS: Record<ActNumber, ActPreset> = {
  // 1: 傍晚暖红灯笼 (warm sunset red/amber, low angle)
  1: {
    position: [-5.6, 4.2, 6.4],
    target: [-1.4, 0.7, -1.2],
    fov: 42,
    sunPos: [-9.0, 3.2, 5.5],
    sunColor: '#ff7b47',
    sunIntensity: 2.35,
    ambientColor: '#5c2d26',
    ambientIntensity: 0.75,
    fogColor: '#2a1614',
    fogDensity: 0.032,
    waterTint: '#b85335',
  },
  // 2: 上午高角度明朗日光 (bright morning high-angle sun)
  2: {
    position: [4.6, 5.8, 6.2],
    target: [0.4, 0.5, -0.3],
    fov: 44,
    sunPos: [4.5, 11.5, 5.0],
    sunColor: '#fff3d6',
    sunIntensity: 2.6,
    ambientColor: '#8fb4cc',
    ambientIntensity: 1.0,
    fogColor: '#c9d9e0',
    fogDensity: 0.018,
    waterTint: '#3e8494',
  },
  // 3: 午后低饱和暖黄斜阳 (muted warm afternoon slant)
  3: {
    position: [6.8, 4.6, 4.8],
    target: [2.4, 0.8, -1.4],
    fov: 43,
    sunPos: [-8.5, 5.2, 3.6],
    sunColor: '#e8c488',
    sunIntensity: 2.0,
    ambientColor: '#787266',
    ambientIntensity: 0.85,
    fogColor: '#8a8272',
    fogDensity: 0.026,
    waterTint: '#59746f',
  },
  // 4: 清晨冷青浓雾 (cool cyan morning mist, higher fogDensity)
  4: {
    position: [-5.8, 4.9, 7.2],
    target: [-2.2, 1.0, 1.8],
    fov: 41,
    sunPos: [5.0, 4.2, -6.5],
    sunColor: '#9ee6eb',
    sunIntensity: 1.55,
    ambientColor: '#4c707a',
    ambientIntensity: 0.9,
    fogColor: '#698a91',
    fogDensity: 0.062,
    waterTint: '#2b5e6b',
  },
  // 5: 黄昏紫金晚霞 (violet-gold twilight)
  5: {
    position: [5.4, 4.0, 7.4],
    target: [1.8, 0.6, 2.0],
    fov: 42,
    sunPos: [-7.5, 3.6, -5.5],
    sunColor: '#ffba5c',
    sunIntensity: 2.15,
    ambientColor: '#5c4673',
    ambientIntensity: 0.82,
    fogColor: '#362742',
    fogDensity: 0.036,
    waterTint: '#6e5275',
  },
};

export const LANDMARK_META: LandmarkMeta[] = [
  {
    id: 'act1',
    act: 1,
    name: '三坊七巷',
    subtitle: '牌坊灯笼 · 启卷卡包',
    modelUrl: '/models/act1_paifang.glb',
    position: [-2.4, 0, -2.0],
    targetScale: 1.5,
    route: '/play/packs',
    focusPos: [-1.1, 2.4, 0.9],
    focusTarget: [-2.4, 0.65, -2.0],
  },
  {
    id: 'act2',
    act: 2,
    name: '上下杭',
    subtitle: '古桥骑楼 · 坊市商行',
    modelUrl: '/models/act2_bridge.glb',
    position: [0.4, 0, -0.3],
    targetScale: 1.3,
    route: '/play/shop',
    focusPos: [1.8, 2.2, 2.2],
    focusTarget: [0.4, 0.5, -0.3],
  },
  {
    id: 'act3',
    act: 3,
    name: '烟台山',
    subtitle: '红砖洋楼 · 闽都舆图',
    modelUrl: '/models/act3_villa.glb',
    position: [2.8, 0, -1.8],
    targetScale: 1.5,
    route: '/play/map',
    focusPos: [4.0, 2.6, 0.9],
    focusTarget: [2.8, 0.8, -1.8],
  },
  {
    id: 'act4',
    act: 4,
    name: '乌塔',
    subtitle: '石塔砚台 · 灵犀对弈',
    modelUrl: '/models/act4_wuta.glb',
    position: [-2.5, 0, 2.2],
    targetScale: 1.9,
    route: '/play/battle',
    focusPos: [-0.8, 3.0, 4.8],
    focusTarget: [-2.5, 1.0, 2.2],
  },
  {
    id: 'act5',
    act: 5,
    name: '中洲岛小店',
    subtitle: '江心暖窗 · 修行养成',
    modelUrl: '/models/act5_shop.glb',
    position: [2.2, 0, 2.4],
    targetScale: 1.35,
    route: '/play/growth',
    focusPos: [3.6, 2.2, 4.8],
    focusTarget: [2.2, 0.6, 2.4],
  },
];

export interface DioramaState {
  mode: DioramaMode;
  activeAct: ActNumber;
  unlockedActs: ActNumber[];
  hoveredLandmark: string | null;
  transitionPulse: number;
  introPlaying: boolean;
  introSeen: boolean;
  quality: DioramaQuality;
  muted: boolean;
  focusTarget: DioramaFocusTarget | null;
  introRequestSeq: number;

  setMode: (mode: DioramaMode) => void;
  setActiveAct: (act: ActNumber) => void;
  unlockAct: (act: ActNumber) => void;
  setUnlockedActs: (acts: ActNumber[]) => void;
  setHoveredLandmark: (id: string | null) => void;
  triggerTransitionPulse: () => void;
  requestIntroSequence: () => void;
  finishIntroSequence: () => void;
  skipIntroToHub: () => void;
  setQuality: (quality: DioramaQuality) => void;
  setMuted: (muted: boolean) => void;
  setFocusTarget: (target: DioramaFocusTarget | null) => void;
}

function dedupeActs(acts: ActNumber[]): ActNumber[] {
  return Array.from(new Set(acts)).sort((a, b) => a - b) as ActNumber[];
}

export const useDioramaStore = create<DioramaState>((set) => ({
  mode: 'background',
  activeAct: 1,
  unlockedActs: [1],
  hoveredLandmark: null,
  transitionPulse: 0,
  introPlaying: false,
  introSeen: false,
  quality: 'high',
  muted: false,
  focusTarget: null,
  introRequestSeq: 0,

  setMode: (mode) => set({ mode }),
  setActiveAct: (activeAct) => set({ activeAct }),
  unlockAct: (act) =>
    set((state) =>
      state.unlockedActs.includes(act)
        ? state
        : { unlockedActs: dedupeActs([...state.unlockedActs, act]) },
    ),
  setUnlockedActs: (acts) => set({ unlockedActs: dedupeActs(acts) }),
  setHoveredLandmark: (hoveredLandmark) => set({ hoveredLandmark }),
  triggerTransitionPulse: () =>
    set((state) => ({ transitionPulse: state.transitionPulse + 1 })),
  requestIntroSequence: () =>
    set((state) => ({
      introPlaying: true,
      introRequestSeq: state.introRequestSeq + 1,
    })),
  finishIntroSequence: () =>
    set({
      introPlaying: false,
      introSeen: true,
      mode: 'story',
    }),
  skipIntroToHub: () =>
    set({
      introPlaying: false,
      introSeen: true,
      mode: 'hub',
    }),
  setQuality: (quality) => set({ quality }),
  setMuted: (muted) => set({ muted }),
  setFocusTarget: (focusTarget) => set({ focusTarget }),
}));
