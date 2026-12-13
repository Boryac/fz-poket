import { create } from 'zustand';
import {
  cancelTftQueue,
  joinTftQueue,
  openTftEventSource,
  sendTftAction,
  type BattleEventEnvelope,
  type TftLobbyView,
} from '@/api/battle';
import { useGameStore } from './useGameStore';

interface TftQueueState {
  inQueue: boolean;
  mode: 'free' | 'bounty';
  count: number;
  since: number;
}

interface TftState {
  connected: boolean;
  eventSource: EventSource | null;
  queue: TftQueueState | null;
  lobby: TftLobbyView | null;
  serverOffset: number;
  error: string | null;

  connect: () => void;
  disconnect: () => void;
  joinQueue: (mode: 'free' | 'bounty', quickStart?: boolean) => Promise<void>;
  cancelQueue: () => Promise<void>;
  act: (
    action: 'buy' | 'sell' | 'reroll' | 'level' | 'toggle' | 'ready' | 'augment' | 'rerollAugment' | 'answer' | 'skill' | 'surrender' | 'leave',
    extra?: Record<string, unknown>,
  ) => Promise<void>;
  surrender: () => Promise<void>;
}

export const useTftStore = create<TftState>((set, get) => ({
  connected: false,
  eventSource: null,
  queue: null,
  lobby: null,
  serverOffset: 0,
  error: null,

  connect: () => {
    if (get().eventSource || typeof EventSource === 'undefined') return;
    const es = openTftEventSource();
    es.onopen = () => set({ connected: true });
    es.onerror = () => set({ connected: false });
    es.onmessage = (event) => {
      let parsed: BattleEventEnvelope;
      try {
        parsed = JSON.parse(event.data) as BattleEventEnvelope;
      } catch {
        return;
      }
      if (parsed.type === 'snapshot') {
        const snap = parsed.data as { kind: string; lobby?: TftLobbyView; queue?: TftQueueState };
        if (snap.kind === 'lobby' && snap.lobby) {
          set({
            lobby: snap.lobby,
            queue: null,
            serverOffset: snap.lobby.serverNow - Date.now(),
          });
        } else if (snap.kind === 'queue' && snap.queue) {
          set({ queue: snap.queue, lobby: null });
        } else {
          set({ queue: null, lobby: null });
        }
        return;
      }
      if (parsed.type === 'queue') {
        const q = parsed.data as TftQueueState;
        set({ queue: q.inQueue ? q : null });
        return;
      }
      if (parsed.type === 'lobby') {
        const l = parsed.data as TftLobbyView;
        set({
          lobby: l,
          queue: null,
          serverOffset: l.serverNow - Date.now(),
        });
        if (l.finished) {
          void useGameStore.getState().reloadData();
        }
        return;
      }
      if (parsed.type === 'left') {
        set({ lobby: null, queue: null });
        void useGameStore.getState().reloadData();
        return;
      }
      if (parsed.type === 'error') {
        const err = parsed.data as { message?: string };
        set({ error: err.message || '闽都之战服务异常' });
      }
    };
    set({ eventSource: es });
  },

  disconnect: () => {
    get().eventSource?.close();
    set({ eventSource: null, connected: false });
  },

  joinQueue: async (mode, quickStart = false) => {
    set({ error: null });
    try {
      await joinTftQueue(mode, quickStart);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '入队失败' });
    }
  },

  cancelQueue: async () => {
    try {
      await cancelTftQueue();
    } catch {
      // ignore
    }
    set({ queue: null });
  },

  act: async (action, extra = {}) => {
    const matchId = get().lobby?.matchId;
    set({ error: null });
    try {
      await sendTftAction({ matchId, action, ...extra });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '操作失败' });
    }
  },

  surrender: async () => {
    const matchId = get().lobby?.matchId;
    if (!matchId) return;
    set({ error: null });
    try {
      await sendTftAction({ matchId, action: 'surrender' });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '弃权失败' });
    }
  },
}));
