import { create } from 'zustand';
import type {
  BattleEventEnvelope,
  TftLobbyView,
  TftSeat,
  TftShopOffer,
  TftUnit,
} from '@/api/battle';
import {
  cancelTftQueue,
  joinTftQueue,
  openTftEventSource,
  sendTftAction,
} from '@/api/battle';
import { useGameStore } from './useGameStore';

function normalizeSeat(seat: TftSeat): TftSeat {
  const normUnit = (u: TftUnit): TftUnit => ({
    ...u,
    tags: Array.isArray(u.tags) ? u.tags : [],
  });
  const normOffer = (o: TftShopOffer): TftShopOffer => ({
    ...o,
    tags: Array.isArray(o.tags) ? o.tags : [],
  });
  return {
    ...seat,
    board: Array.isArray(seat.board) ? seat.board.map(normUnit) : [],
    bench: Array.isArray(seat.bench) ? seat.bench.map(normUnit) : [],
    shop: Array.isArray(seat.shop) ? seat.shop.map(normOffer) : [],
    activeSynergies: Array.isArray(seat.activeSynergies) ? seat.activeSynergies : [],
    augments: Array.isArray(seat.augments) ? seat.augments : [],
  };
}

export function normalizeTftLobby(lobby: TftLobbyView): TftLobbyView {
  const seats = Array.isArray(lobby.seats) ? lobby.seats.map(normalizeSeat) : [];
  const me = lobby.me ? normalizeSeat(lobby.me) : seats[lobby.youSeat];
  const augment = lobby.augment
    ? {
        ...lobby.augment,
        choices: Array.isArray(lobby.augment.choices) ? lobby.augment.choices : [],
      }
    : undefined;
  return {
    ...lobby,
    seats,
    me,
    augment,
  };
}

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
  leftMatchIds: string[];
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
  leaveFinished: () => void;
}

export const useTftStore = create<TftState>((set, get) => ({
  connected: false,
  eventSource: null,
  queue: null,
  lobby: null,
  leftMatchIds: [],
  serverOffset: 0,
  error: null,

  connect: () => {
    const cur = get().lobby;
    if (cur && (cur.finished || cur.me?.eliminated)) {
      set({ lobby: null, queue: null });
    }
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
          if (get().leftMatchIds.includes(snap.lobby.matchId) && (snap.lobby.finished || snap.lobby.me?.eliminated)) {
            set({ lobby: null, queue: null });
            return;
          }
          const norm = normalizeTftLobby(snap.lobby);
          set({
            lobby: norm,
            queue: null,
            serverOffset: norm.serverNow - Date.now(),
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
        const raw = parsed.data as TftLobbyView;
        if (get().leftMatchIds.includes(raw.matchId)) {
          return;
        }
        const l = normalizeTftLobby(raw);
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

  leaveFinished: () => {
    const matchId = get().lobby?.matchId;
    set((state) => ({
      lobby: null,
      queue: null,
      error: null,
      leftMatchIds: matchId && !state.leftMatchIds.includes(matchId)
        ? [...state.leftMatchIds, matchId]
        : state.leftMatchIds,
    }));
    if (matchId) {
      void sendTftAction({ matchId, action: 'leave' }).catch(() => {});
    }
  },
}));
