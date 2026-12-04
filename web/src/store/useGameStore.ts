import { create } from 'zustand';
import localforage from 'localforage';
import type {
  AccountProfile,
  Bootstrap,
  CheckinLog,
  DustBalance,
  OddsTable,
  PackInstance,
  PityState,
  UserCard,
} from '@/types';
import { POIS } from '@/data/pois';
import { getCard } from '@/data/cards';
import {
  changePassword as changePasswordApi,
  completeCheckin,
  createCheckin,
  decomposeCard,
  exchangePack as exchangePackApi,
  fetchAccount,
  fetchBootstrap,
  fetchCollection,
  fetchOdds,
  fetchPois,
  fetchRecords,
  loginAccount,
  logoutAccount,
  openPack,
  readDustTotal,
  registerAccount,
  settlePack,
  type SettleResult,
} from '@/api/endpoints';
import { clearCsrfToken } from '@/api/client';
import { isRecord } from '@/api/endpoints';

export type GameMode = 'demo' | 'real';

export const DEMO_STORAGE_KEY = 'fz-demo';
export const MODE_STORAGE_KEY = 'fz-mode';
const SOUND_STORAGE_KEY = 'fz-sound';

let initRunning = false;

function readMode(): GameMode {
  // 生产构建始终使用服务端真实数据；开发服务器保留 localStorage 开关用于本地调试。
  if (!import.meta.env.DEV) return 'real';
  try {
    return window.localStorage.getItem(MODE_STORAGE_KEY) === 'demo' ? 'demo' : 'real';
  } catch {
    return 'real';
  }
}

function writeMode(mode: GameMode): void {
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // storage may be unavailable; mode stays in memory for this session
  }
}

function readSound(): boolean {
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

function writeSound(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // non-fatal preference write
  }
}

interface GameState {
  ready: boolean;
  mode: GameMode;
  playerId: string;
  configVersion: string;
  pois: typeof POIS;
  packs: PackInstance[];
  cards: UserCard[];
  dust: DustBalance[];
  pity: PityState[];
  checkins: CheckinLog[];
  daily: Record<string, number>;
  odds: OddsTable[];
  account: AccountProfile | null;
  soundEnabled: boolean;
  loading: boolean;
  error: string | null;
  lastSettle: SettleResult | null;

  init: () => Promise<void>;
  setMode: (mode: GameMode) => Promise<void>;
  resetDemo: () => Promise<void>;
  toggleSound: () => void;
  startCheckin: (poiId: string) => Promise<CheckinLog | null>;
  finishCheckin: (checkinId: string, samples?: unknown[]) => Promise<boolean>;
  openPackNow: (packId: string) => Promise<PackInstance | null>;
  settle: (packId: string) => Promise<void>;
  decompose: (cardId: string) => Promise<number>;
  exchangePack: (packType: 'S' | 'A' | 'B') => Promise<PackInstance | null>;
  reloadCollection: () => Promise<void>;
  reloadData: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  login: (username: string, password: string) => Promise<string | null>;
  register: (username: string, password: string) => Promise<string | null>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<string | null>;
  getDust: () => number;
}

interface DemoSnapshot {
  playerId: string;
  packs: PackInstance[];
  cards: UserCard[];
  dust: DustBalance[];
  pity: PityState[];
  checkins: CheckinLog[];
  daily: Record<string, number>;
  soundEnabled: boolean;
}

function buildDemoPacks(): PackInstance[] {
  return [
    {
      id: 'pack-demo-001',
      packType: 'S',
      poiId: 'poi-sanfang',
      seed: 'demo-seed-001',
      grantedAt: '2026-12-01T09:00:00.000Z',
      status: 'unopened',
      cardIds: ['card-n-01', 'card-n-02', 'card-sr-01'],
    },
    {
      id: 'pack-demo-002',
      packType: 'S',
      poiId: 'poi-shangxiahang',
      seed: 'demo-seed-002',
      grantedAt: '2026-12-02T10:30:00.000Z',
      status: 'unopened',
      cardIds: ['card-sr-03', 'card-n-01', 'card-ssr-02'],
    },
  ];
}

function buildDemoCards(): UserCard[] {
  return [
    {
      id: 'uc-demo-001',
      packId: 'pack-demo-003',
      cardDefId: 'card-n-01',
      poiId: 'poi-sanfang',
      obtainedAt: '2026-11-28T08:00:00.000Z',
      source: 'pack',
      isNew: false,
      settled: true,
    },
    {
      id: 'uc-demo-002',
      packId: 'pack-demo-003',
      cardDefId: 'card-n-02',
      poiId: 'poi-sanfang',
      obtainedAt: '2026-11-28T08:00:00.000Z',
      source: 'pack',
      isNew: false,
      settled: true,
    },
  ];
}

function buildDemoBootstrap(): Bootstrap {
  return {
    playerId: 'demo-player',
    mode: 'demo',
    configVersion: '2026-12-04.1',
    dust: [{ poiId: 'poi-sanfang', amount: 120 }],
    packs: buildDemoPacks(),
    cards: buildDemoCards(),
    pity: [{ packType: 'S', packsSinceSsr: 4 }],
    checkins: [],
    daily: {},
  };
}

async function loadDemoSnapshot(): Promise<DemoSnapshot | null> {
  try {
    const value = await localforage.getItem<DemoSnapshot>(DEMO_STORAGE_KEY);
    if (!value) return null;
    if (!Array.isArray(value.packs) || !Array.isArray(value.cards)) return null;
    return value;
  } catch {
    return null;
  }
}

async function saveDemoSnapshot(snapshot: DemoSnapshot): Promise<void> {
  try {
    await localforage.setItem(DEMO_STORAGE_KEY, snapshot);
  } catch {
    // localforage failure is non-fatal; demo data simply resets next launch.
  }
}

function demoSnapshotFrom(state: Pick<GameState, 'packs' | 'cards' | 'dust' | 'pity' | 'checkins' | 'daily' | 'soundEnabled'>): DemoSnapshot {
  return {
    playerId: 'demo-player',
    packs: state.packs,
    cards: state.cards,
    dust: state.dust,
    pity: state.pity,
    checkins: state.checkins,
    daily: state.daily,
    soundEnabled: state.soundEnabled,
  };
}

function normalizeBootstrap(bootstrap: Bootstrap): Pick<GameState, 'playerId' | 'configVersion' | 'packs' | 'cards' | 'dust' | 'pity' | 'checkins' | 'daily'> {
  return {
    playerId: bootstrap.playerId,
    configVersion: bootstrap.configVersion,
    packs: Array.isArray(bootstrap.packs) ? bootstrap.packs : [],
    cards: Array.isArray(bootstrap.cards) ? bootstrap.cards : [],
    dust: Array.isArray(bootstrap.dust) ? bootstrap.dust : [],
    pity: Array.isArray(bootstrap.pity) ? bootstrap.pity : [],
    checkins: Array.isArray(bootstrap.checkins) ? bootstrap.checkins : [],
    daily: bootstrap.daily ?? {},
  };
}

export const useGameStore = create<GameState>((set, get) => ({
  ready: false,
  mode: readMode(),
  playerId: '',
  configVersion: '',
  pois: POIS,
  packs: [],
  cards: [],
  dust: [],
  pity: [],
  checkins: [],
  daily: {},
  odds: [],
  account: null,
  soundEnabled: readSound(),
  loading: false,
  error: null,
  lastSettle: null,

  init: async () => {
    if (get().ready || initRunning) return;
    initRunning = true;
    set({ loading: true, error: null });
    try {
      if (get().mode === 'demo') {
        const snapshot = await loadDemoSnapshot();
        const base = normalizeBootstrap(buildDemoBootstrap());
        if (snapshot) {
          set({
            ...base,
            account: null,
            packs: snapshot.packs,
            cards: snapshot.cards,
            dust: snapshot.dust,
            pity: snapshot.pity,
            checkins: snapshot.checkins,
            daily: snapshot.daily,
            soundEnabled: snapshot.soundEnabled,
            ready: true,
            loading: false,
          });
        } else {
          set({ ...base, account: null, ready: true, loading: false });
        }
        return;
      }

      // Bootstrap first: on a fresh browser it creates the anonymous session,
      // so the parallel public reads below do not race into 401s.
      const bootstrap = await fetchBootstrap();
      const [pois, odds, records] = await Promise.all([
        fetchPois().catch(() => POIS),
        fetchOdds().catch(() => []),
        fetchRecords().catch(() => []),
      ]);
      set({
        ...normalizeBootstrap(bootstrap),
        account: bootstrap.account ?? (await fetchAccount().catch(() => null)),
        pois: pois.length > 0 ? pois : POIS,
        odds,
        checkins: records.length > 0 ? records : bootstrap.checkins,
        ready: true,
        loading: false,
      });
    } catch (err) {
      set({
        ready: true,
        loading: false,
        error: err instanceof Error ? err.message : '初始化失败，请稍后重试。',
      });
    } finally {
      initRunning = false;
    }
  },

  setMode: async (mode) => {
    if (get().mode === mode && get().ready) return;
    clearCsrfToken();
    writeMode(mode);
    set({ mode, ready: false, error: null, account: null });
    await get().init();
  },

  resetDemo: async () => {
    const fresh = normalizeBootstrap(buildDemoBootstrap());
    set({ ...fresh, ready: true, loading: false, error: null });
    await saveDemoSnapshot(demoSnapshotFrom(get()));
  },

  toggleSound: () => {
    const soundEnabled = !get().soundEnabled;
    set({ soundEnabled });
    writeSound(soundEnabled);
    if (get().mode === 'demo') {
      void saveDemoSnapshot(demoSnapshotFrom(get()));
    }
  },

  startCheckin: async (poiId) => {
    if (get().mode === 'demo') {
      const now = new Date().toISOString();
      const log: CheckinLog = {
        id: `checkin-demo-${Date.now()}`,
        poiId,
        startedAt: now,
        result: 'pending',
        staySec: 8,
      };
      set((state) => ({ checkins: [...state.checkins, log], daily: { ...state.daily, [poiId]: (state.daily[poiId] ?? 0) + 1 } }));
      return log;
    }
    try {
      const log = await createCheckin(poiId);
      set((state) => ({ checkins: [...state.checkins.filter((item) => item.id !== log.id), log] }));
      return log;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '签到失败。' });
      return null;
    }
  },

  finishCheckin: async (checkinId, samples) => {
    if (get().mode === 'demo') {
      set((state) => ({
        checkins: state.checkins.map((item) =>
          item.id === checkinId ? { ...item, result: 'success', completedAt: new Date().toISOString() } : item,
        ),
      }));
      return true;
    }
    try {
      await completeCheckin(checkinId, samples);
      set((state) => ({
        checkins: state.checkins.map((item) =>
          item.id === checkinId ? { ...item, result: 'success', completedAt: new Date().toISOString() } : item,
        ),
      }));
      return true;
    } catch {
      return false;
    }
  },

  openPackNow: async (packId) => {
    if (get().mode === 'demo') {
      const pack = get().packs.find((item) => item.id === packId);
      if (!pack) return null;
      const opened: PackInstance = { ...pack, status: 'opened', openedAt: new Date().toISOString() };
      const cards: UserCard[] = pack.cardIds.map((cardDefId, index) => ({
        id: `uc-demo-${Date.now()}-${index}`,
        packId,
        cardDefId,
        poiId: pack.poiId,
        obtainedAt: new Date().toISOString(),
        source: 'pack' as const,
        isNew: !get().cards.some((owned) => owned.cardDefId === cardDefId),
      }));
      set((state) => ({
        packs: state.packs.map((item) => (item.id === packId ? opened : item)),
        cards: [...cards, ...state.cards],
      }));
      await saveDemoSnapshot(demoSnapshotFrom(get()));
      return opened;
    }
    try {
      const opened = await openPack(packId);
      set((state) => ({ packs: state.packs.map((item) => (item.id === packId ? opened : item)) }));
      return opened;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '开包失败。' });
      return null;
    }
  },

  settle: async (packId) => {
    if (get().mode === 'demo') {
      const grains: number[] = get()
        .cards.filter((card) => card.packId === packId && card.cardDefId !== undefined)
        .map((card) => {
          const def = getCard(card.cardDefId);
          return def?.rarity === 'N' ? 2 : def?.rarity === 'SR' ? 20 : 0;
        });
      const gained = grains.reduce((sum, amount) => sum + amount, 0);
      if (gained > 0) {
        set((state) => ({
          dust: state.dust.map((item) =>
            item.poiId === 'poi-sanfang' ? { ...item, amount: item.amount + gained } : item,
          ),
        }));
      }
      await saveDemoSnapshot(demoSnapshotFrom(get()));
      return;
    }
    try {
      const result = await settlePack(packId, {});
      set({ lastSettle: result });
      await get().reloadCollection();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '结算失败。' });
    }
  },

  decompose: async (cardId) => {
    if (get().mode === 'demo') {
      const card = get().cards.find((item) => item.id === cardId);
      const def = card ? getCard(card.cardDefId) : undefined;
      const gained = def?.rarity === 'N' ? 2 : def?.rarity === 'R' ? 6 : def?.rarity === 'SR' ? 20 : 0;
      if (gained > 0) {
        set((state) => ({
          dust: state.dust.map((item) =>
            item.poiId === 'poi-sanfang' ? { ...item, amount: item.amount + gained } : item,
          ),
          cards: state.cards.filter((item) => item.id !== cardId),
        }));
      }
      await saveDemoSnapshot(demoSnapshotFrom(get()));
      return gained;
    }
    try {
      const result = await decomposeCard(cardId);
      const gained = result.dust_earned;
      if (gained > 0) {
        set((state) => ({
          dust: state.dust.map((item) =>
            item.poiId === 'poi-sanfang' ? { ...item, amount: item.amount + gained } : item,
          ),
        }));
      }
      await get().reloadCollection();
      return gained;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '分解失败。' });
      return 0;
    }
  },

  exchangePack: async (packType) => {
    if (get().mode === 'demo') {
      const demoPacks: PackInstance[] = buildDemoPacks();
      const pack = demoPacks[Math.floor(Math.random() * demoPacks.length)];
      set((state) => ({ packs: [...state.packs, pack] }));
      await saveDemoSnapshot(demoSnapshotFrom(get()));
      return pack;
    }
    try {
      const result = await exchangePackApi(packType);
      const record = isRecord(result) ? (result as Record<string, unknown>) : {};
      const pack: PackInstance = {
        id: String(record.id ?? ''),
        packType: (String(record.pack_type ?? packType) as PackInstance['packType']),
        poiId: String(record.poi_id ?? 'poi-sanfang'),
        seed: String(record.seed ?? ''),
        grantedAt: String(record.granted_at ?? new Date().toISOString()),
        status: (String(record.status ?? 'unopened') as PackInstance['status']),
        cardIds: Array.isArray(record.card_ids) ? (record.card_ids as string[]) : [],
      };
      set((state) => ({ packs: [...state.packs, pack] }));
      return pack;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '兑换失败。' });
      return null;
    }
  },

  reloadCollection: async () => {
    if (get().mode === 'real') {
      try {
        const cards = await fetchCollection();
        set({ cards });
      } catch {
        // keep previous cards on transient failure
      }
    }
  },

  reloadData: async () => {
    if (get().mode !== 'real') return;
    try {
      const bootstrap = await fetchBootstrap();
      set({
        ...normalizeBootstrap(bootstrap),
        account: bootstrap.account ?? get().account,
        checkins: bootstrap.checkins,
        ready: true,
        loading: false,
      });
    } catch {
      // keep current state on transient failure
    }
  },

  refreshAccount: async () => {
    if (get().mode !== 'real') return;
    try {
      set({ account: await fetchAccount() });
    } catch {
      // ignore transient account failures
    }
  },

  login: async (username, password) => {
    if (get().mode !== 'real') await get().setMode('real');
    try {
      const result = await loginAccount(username, password);
      set({ account: result.account, ready: false, error: null });
      await get().init();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : '登录失败，请稍后重试。';
    }
  },

  register: async (username, password) => {
    if (get().mode !== 'real') await get().setMode('real');
    try {
      const result = await registerAccount(username, password);
      set({ account: result.account, ready: false, error: null });
      await get().init();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : '注册失败，请稍后重试。';
    }
  },

  logout: async () => {
    try {
      await logoutAccount();
    } catch {
      // ignore network failures; local session is dropped below
    }
    clearCsrfToken();
    set({ account: null, ready: false, error: null });
    await get().init();
  },

  changePassword: async (currentPassword, newPassword) => {
    try {
      await changePasswordApi(currentPassword, newPassword);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : '修改失败，请稍后重试。';
    }
  },

  getDust: () => readDustTotal(get().dust),
}));

export const DEMO_PACK_COUNT = 2;
