import { create } from 'zustand';

interface CinemaState {
  storyReady: boolean;
  storyAct: number;
}

export const useCinemaStore = create<CinemaState>(() => ({ storyReady: false, storyAct: 1 }));
