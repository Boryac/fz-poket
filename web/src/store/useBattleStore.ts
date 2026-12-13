import { create } from 'zustand';
import {
  ackBattleResult,
  cancelBattleQueue,
  fetchBattleConfig,
  fetchBattleLoadout,
  forfeitBattle,
  joinBattleQueue,
  openBattleEventSource,
  rematchBattle,
  rerollBattleAugment,
  saveBattleLoadout,
  selectBattleAugment,
  submitBattleAnswer,
  useBattleSkill,
  type BattleConfig,
  type BattleEventEnvelope,
  type BattleQueueView,
  type BattleRematchView,
  type BattleResultView,
  type BattleRoomSnapshot,
  type BattleSnapshotEvent,
  type BattleStakeCard,
  type BattleStakeRarity,
} from '@/api/battle';
import { useStoryStore } from './useStoryStore';

type BattleUiPhase = 'prep' | 'queue' | 'augment' | 'matched' | 'playing' | 'roundEnd' | 'result';

interface BattleState {
  config: BattleConfig | null;
  configError: string | null;
  phase: BattleUiPhase;
  characterId: string;
  stakeRarity: BattleStakeRarity;
  stake: Record<string, number>;
  loadoutCardIds: string[];
  queue: BattleQueueView | null;
  room: BattleRoomSnapshot | null;
  result: BattleResultView | null;
  rematch: BattleRematchView | null;
  matchNotice: string | null;
  error: string | null;
  connected: boolean;
  serverOffset: number;
  selectedOption: number | null;
  eventSource: EventSource | null;
  /** 玩家确认认输并离开对局后置真：抑制服务端回推的终态，保持 prep。 */
  leaveAfterForfeit: boolean;

  loadConfig: () => Promise<void>;
  connect: () => void;
  disconnect: () => void;
  setCharacter: (id: string) => void;
  setStakeRarity: (rarity: BattleStakeRarity) => void;
  toggleStakeCard: (cardDefId: string, owned: number, required: number) => void;
  adjustStakeCard: (cardDefId: string, delta: number, owned: number, required: number) => void;
  clearStake: () => void;
  loadLoadout: () => Promise<void>;
  toggleLoadoutCard: (cardDefId: string) => void;
  clearLoadout: () => void;
  selectAugment: (augmentId: string) => Promise<void>;
  rerollAugment: () => Promise<void>;
  useSkill: (skill: 'break' | 'swap' | 'wager' | 'sabotage') => Promise<void>;
  joinQueue: () => Promise<void>;
  cancelQueue: () => Promise<void>;
  answer: (option: number) => Promise<void>;
  forfeit: () => Promise<void>;
  forfeitAndReturn: () => Promise<void>;
  sendRematch: (action: 'invite' | 'accept' | 'decline' | 'confirm', stake?: BattleStakeCard[]) => Promise<void>;
  resetToPrep: () => void;
  syncServerNow: (serverNow: number) => void;
}

const initial = {
  config: null as BattleConfig | null,
  configError: null as string | null,
  phase: 'prep' as BattleUiPhase,
  characterId: '',
  stakeRarity: 'SR' as BattleStakeRarity,
  stake: {} as Record<string, number>,
  loadoutCardIds: [] as string[],
  queue: null as BattleQueueView | null,
  room: null as BattleRoomSnapshot | null,
  result: null as BattleResultView | null,
  rematch: null as BattleRematchView | null,
  matchNotice: null as string | null,
  error: null as string | null,
  connected: false,
  serverOffset: 0,
  selectedOption: null as number | null,
  eventSource: null as EventSource | null,
  leaveAfterForfeit: false,
};

function phaseFromRoom(room: BattleRoomSnapshot): BattleUiPhase {
  if (room.phase === 'augment') return 'augment';
  if (room.phase === 'roundStart') return 'matched';
  if (room.phase === 'question' || room.phase === 'reveal') return 'playing';
  if (room.phase === 'roundEnd') return 'roundEnd';
  return 'playing';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '请求失败，请稍后重试';
}

export const useBattleStore = create<BattleState>((set, get) => ({
  ...initial,

  loadConfig: async () => {
    try {
      const config = await fetchBattleConfig();
      const unlocked = new Set(config.unlockedCharacters ?? []);
      const cur = get().characterId;
      set({
        config,
        configError: null,
        characterId: cur && unlocked.has(cur) ? cur : '',
      });
    } catch (error) {
      set({ configError: errorMessage(error) });
    }
  },

  connect: () => {
    if (get().eventSource || typeof EventSource === 'undefined') return;
    const source = openBattleEventSource();
    source.onopen = () => set({ connected: true });
    source.onerror = () => set({ connected: false });
    source.onmessage = (event) => {
      let parsed: BattleEventEnvelope;
      try {
        parsed = JSON.parse(event.data) as BattleEventEnvelope;
      } catch {
        return;
      }
      const current = get();
      if (parsed.type === 'snapshot') {
        const snapshot = parsed.data as BattleSnapshotEvent;
        if (snapshot.kind === 'room' && snapshot.room) {
          if (current.leaveAfterForfeit && snapshot.result) return;
          current.syncServerNow(snapshot.room.serverNow);
          set({
            room: snapshot.room,
            queue: null,
            phase: snapshot.result ? 'result' : phaseFromRoom(snapshot.room),
            result: snapshot.result ?? null,
            rematch: snapshot.rematch ?? null,
          });
        } else if (snapshot.kind === 'queue' && snapshot.queue) {
          set({ phase: 'queue', queue: snapshot.queue, room: null, rematch: null });
        } else {
          set({ phase: 'prep', queue: null, room: null, result: null, rematch: null });
        }
        return;
      }
      if (parsed.type === 'queue') {
        const queue = parsed.data as BattleQueueView;
        if (queue.inQueue) {
          set({ phase: 'queue', queue });
        } else if (!get().room) {
          set({ phase: 'prep', queue: null });
        }
        return;
      }
      if (parsed.type === 'matched') {
        const data = parsed.data as { room?: BattleRoomSnapshot; isBot?: boolean; opponentStakeRarity?: string };
        if (data.room) {
          current.syncServerNow(data.room.serverNow);
          const matchNotice = data.isBot
            ? '暂未匹配到真人，已为你安排 AI 陪练'
            : data.opponentStakeRarity
              ? `匹配成功 · 对手押注档位：${data.opponentStakeRarity}`
              : null;
          set({
            phase: 'matched',
            room: data.room,
            queue: null,
            result: null,
            rematch: null,
            matchNotice,
            selectedOption: null,
          });
        }
        return;
      }
      if (parsed.type === 'state') {
        const data = parsed.data as { room?: BattleRoomSnapshot };
        if (data.room) {
          const previousQuestion = current.room?.current?.id;
          current.syncServerNow(data.room.serverNow);
          set({
            room: data.room,
            phase: phaseFromRoom(data.room),
            selectedOption: data.room.current?.id === previousQuestion ? current.selectedOption : null,
          });
        }
        return;
      }
      if (parsed.type === 'matchEnd') {
        // 玩家确认认输后主动离开：忽略服务端回推的终态，保持 prep。
        if (get().leaveAfterForfeit) return;
        set({ result: parsed.data as BattleResultView, phase: 'result', selectedOption: null, matchNotice: null });
        // 对局结束：通知剧情系统（服务端核验 battle_finished）。
        const data = parsed.data as BattleResultView;
        if (data && Object.keys(data).length > 0) {
          void useStoryStore.getState().completeCurrentStep();
        }
        return;
      }
      if (parsed.type === 'rematch') {
        const data = parsed.data as BattleRematchView;
        if (data?.serverNow) {
          current.syncServerNow(data.serverNow);
        }
        set({ rematch: data });
        return;
      }
      if (parsed.type === 'error') {
        const data = parsed.data as { message?: string };
        set({ error: data.message || '对战服务出错' });
      }
    };
    set({ eventSource: source });
  },

  disconnect: () => {
    get().eventSource?.close();
    set({ eventSource: null, connected: false });
  },

  setCharacter: (characterId) => set({ characterId }),
  setStakeRarity: (stakeRarity) => set({ stakeRarity, stake: {} }),

  toggleStakeCard: (cardDefId, owned, required) => {
    const current = get().stake;
    const next = { ...current };
    if (next[cardDefId]) {
      delete next[cardDefId];
      set({ stake: next });
      return;
    }
    const used = Object.values(current).reduce((sum, value) => sum + value, 0);
    if (used >= required || owned <= 0) return;
    next[cardDefId] = Math.min(owned, required - used);
    set({ stake: next });
  },

  adjustStakeCard: (cardDefId, delta, owned, required) => {
    const current = get().stake;
    const next = { ...current };
    const curVal = next[cardDefId] ?? 0;
    const usedOthers = Object.entries(current).reduce(
      (sum, [id, value]) => (id === cardDefId ? sum : sum + value),
      0,
    );
    const maxAllowed = Math.min(owned, Math.max(0, required - usedOthers));
    const target = Math.max(0, Math.min(maxAllowed, curVal + delta));
    if (target === curVal) return;
    if (target <= 0) delete next[cardDefId];
    else next[cardDefId] = target;
    set({ stake: next });
  },

  clearStake: () => set({ stake: {} }),

  loadLoadout: async () => {
    try {
      const ids = await fetchBattleLoadout();
      set({ loadoutCardIds: ids });
    } catch {
      // ignore if offline
    }
  },

  toggleLoadoutCard: (cardDefId: string) => {
    const cur = get().loadoutCardIds;
    const next = cur.includes(cardDefId)
      ? cur.filter((id) => id !== cardDefId)
      : cur.length < 7
        ? [...cur, cardDefId]
        : cur;
    set({ loadoutCardIds: next });
    void saveBattleLoadout(next).catch(() => {});
  },

  clearLoadout: () => {
    set({ loadoutCardIds: [] });
    void saveBattleLoadout([]).catch(() => {});
  },

  selectAugment: async (augmentId: string) => {
    try {
      await selectBattleAugment(augmentId);
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  rerollAugment: async () => {
    try {
      await rerollBattleAugment();
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  useSkill: async (skill: 'break' | 'swap' | 'wager' | 'sabotage') => {
    try {
      await useBattleSkill(skill);
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  joinQueue: async () => {
    const { characterId, stake, loadoutCardIds } = get();
    const cards: BattleStakeCard[] = Object.entries(stake).map(([cardDefId, copies]) => ({ cardDefId, copies }));
    if (cards.length === 0) {
      set({ error: '请先选择赌注' });
      return;
    }
    set({ error: null, phase: 'queue', leaveAfterForfeit: false });
    try {
      await joinBattleQueue(characterId, cards, loadoutCardIds);
      // 入队成功即推进剧情对战步骤（battle_queued 由服务端核验）。
      void useStoryStore.getState().completeCurrentStep();
    } catch (error) {
      set({ phase: 'prep', error: errorMessage(error) });
    }
  },

  cancelQueue: async () => {
    try {
      await cancelBattleQueue();
    } catch {
      // the queue is also cleaned up when the SSE connection drops
    }
    set({ phase: 'prep', queue: null });
  },

  answer: async (option) => {
    const { room, selectedOption } = get();
    if (!room?.current || selectedOption !== null) return;
    set({ selectedOption: option, error: null });
    try {
      await submitBattleAnswer({
        matchId: room.matchId,
        round: room.round,
        questionId: room.current.id,
        option,
      });
    } catch (error) {
      set({ selectedOption: null, error: errorMessage(error) });
    }
  },

  forfeit: async () => {
    const { room } = get();
    if (!room) return;
    try {
      await forfeitBattle(room.matchId);
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  forfeitAndReturn: async () => {
    const { room, result } = get();
    // 先置标志：无论认输请求是否成功，都忽略随后 SSE 回推的终态，直接回到准备页。
    set({ leaveAfterForfeit: true });
    if (room) {
      try {
        await forfeitBattle(room.matchId);
      } catch {
        // 认输请求失败也允许玩家离开对局。
      }
    }
    if (result?.matchId) {
      void ackBattleResult(result.matchId).catch(() => {});
    }
    set({
      phase: 'prep',
      queue: null,
      room: null,
      result: null,
      rematch: null,
      matchNotice: null,
      error: null,
      selectedOption: null,
      stake: {},
      stakeRarity: 'SR',
    });
  },

  sendRematch: async (action, stake) => {
    const matchId = get().result?.matchId ?? get().rematch?.matchId;
    if (!matchId) return;
    set({ error: null });
    try {
      await rematchBattle({ matchId, action, stake });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },

  resetToPrep: () => {
    const matchId = get().result?.matchId;
    if (matchId) {
      void ackBattleResult(matchId).catch(() => {});
    }
    set({
      phase: 'prep',
      queue: null,
      room: null,
      result: null,
      rematch: null,
      matchNotice: null,
      error: null,
      selectedOption: null,
      stake: {},
      stakeRarity: 'SR',
      leaveAfterForfeit: false,
    });
  },

  syncServerNow: (serverNow) => {
    if (!Number.isFinite(serverNow)) return;
    set({ serverOffset: serverNow - Date.now() });
  },
}));
