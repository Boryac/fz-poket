import { create } from 'zustand';
import type {
  AccountProfile,
  Bootstrap,
  CheckinLog,
  DustBalance,
  OddsTable,
  PackInstance,
  PityState,
  StoryProgress,
  UserCard,
} from '@/types';
import { POIS } from '@/data/pois';
import { getCard } from '@/data/cards';
// 剧情系统只在这个 store 的动作成功后被通知；两库互相只在动作内部取状态，无模块级依赖。
import { useStoryStore } from './useStoryStore';
import {
  changePassword as changePasswordApi,
  completeCheckin,
  createCheckin,
  decomposeCard,
  exchangePack as exchangePackApi,
  fetchAccount,
  fetchBootstrap,
  fetchCollection,
  fetchConfig,
  fetchDust,
  fetchOdds,
  fetchPois,
  loginAccount,
  logoutAccount,
  openPack,
  readDustTotal,
  registerAccount,
  settlePack,
  updateProfile as updateProfileApi,
  type DecomposeResult,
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
  /** 共享碎片钱包（服务端权威，与菜总同一份）。 */
  fragments: number;
  caizong: Bootstrap['caizong'] | null;
  pity: PityState[];
  checkins: CheckinLog[];
  daily: Record<string, number>;
  /** 故事模式进度（bootstrap.story），供剧情系统读取。 */
  story: StoryProgress | null;
  odds: OddsTable[];
  account: AccountProfile | null;
  soundEnabled: boolean;
  loading: boolean;
  error: string | null;
  lastSettle: SettleResult | null;
  tileCrs: 'wgs84' | 'gcj02';
  tileAttribution: string;

  init: () => Promise<void>;
  setMode: (mode: GameMode) => Promise<void>;
  resetDemo: () => Promise<void>;
  toggleSound: () => void;
  startCheckin: (poiId: string) => Promise<CheckinLog | null>;
  finishCheckin: (checkinId: string, samples?: unknown[]) => Promise<boolean>;
  openPackNow: (packId: string) => Promise<PackInstance | null>;
  settle: (packId: string) => Promise<void>;
  decompose: (cardDefId: string, count?: number, currency?: 'dust' | 'fragment') => Promise<DecomposeResult | null>;
  exchangePack: (packType: 'S' | 'A' | 'B') => Promise<PackInstance | null>;
  reloadCollection: () => Promise<void>;
  reloadData: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  updateProfile: (displayName: string, avatar: string) => Promise<string | null>;
  refreshDust: () => Promise<void>;
  login: (username: string, password: string) => Promise<string | null>;
  register: (username: string, password: string) => Promise<string | null>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<string | null>;
  getDust: () => number;
  getFragments: () => number;
}

interface DemoSnapshot {
  playerId: string;
  packs: PackInstance[];
  cards: UserCard[];
  dust: DustBalance[];
  fragments?: number;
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
    configVersion: '2026-12-05.1',
    dust: [{ poiId: 'poi-sanfang', amount: 120 }],
    fragments: 12,
    caizong: { linked: false, trips: 0, postcards: 0, stamps: 0, achievements: 0, shopLevel: 1 },
    packs: buildDemoPacks(),
    cards: buildDemoCards(),
    pity: [{ packType: 'S', packsSinceSsr: 4 }],
    checkins: [],
    daily: {},
  };
}

async function loadDemoSnapshot(): Promise<DemoSnapshot | null> {
  try {
    // localforage 只在演示模式才用到：演示快照的读写路径动态导入，
    // 生产（real）模式的入口不再携带这个库。
    const { default: localforage } = await import('localforage');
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
    const { default: localforage } = await import('localforage');
    await localforage.setItem(DEMO_STORAGE_KEY, snapshot);
  } catch {
    // localforage failure is non-fatal; demo data simply resets next launch.
  }
}

function demoSnapshotFrom(state: Pick<GameState, 'packs' | 'cards' | 'dust' | 'fragments' | 'pity' | 'checkins' | 'daily' | 'soundEnabled'>): DemoSnapshot {
  return {
    playerId: 'demo-player',
    packs: state.packs,
    cards: state.cards,
    dust: state.dust,
    fragments: state.fragments,
    pity: state.pity,
    checkins: state.checkins,
    daily: state.daily,
    soundEnabled: state.soundEnabled,
  };
}

function normalizeBootstrap(bootstrap: Bootstrap): Pick<GameState, 'playerId' | 'configVersion' | 'packs' | 'cards' | 'dust' | 'fragments' | 'caizong' | 'pity' | 'checkins' | 'daily' | 'story'> {
  return {
    playerId: bootstrap.playerId,
    configVersion: bootstrap.configVersion,
    packs: Array.isArray(bootstrap.packs) ? bootstrap.packs : [],
    cards: Array.isArray(bootstrap.cards) ? bootstrap.cards : [],
    dust: Array.isArray(bootstrap.dust) ? bootstrap.dust : [],
    fragments: Number(bootstrap.fragments ?? 0),
    caizong: bootstrap.caizong ?? null,
    pity: Array.isArray(bootstrap.pity) ? bootstrap.pity : [],
    checkins: Array.isArray(bootstrap.checkins) ? bootstrap.checkins : [],
    daily: bootstrap.daily ?? {},
    story: bootstrap.story ?? null,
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
  fragments: 0,
  caizong: null,
  pity: [],
  checkins: [],
  daily: {},
  story: null,
  odds: [],
  account: null,
  soundEnabled: readSound(),
  loading: false,
  error: null,
  lastSettle: null,
  tileCrs: 'wgs84',
  tileAttribution: 'OpenStreetMap contributors',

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
            story: null,
            packs: snapshot.packs,
            cards: snapshot.cards,
            dust: snapshot.dust,
            fragments: snapshot.fragments ?? base.fragments,
            pity: snapshot.pity,
            checkins: snapshot.checkins,
            daily: snapshot.daily,
            soundEnabled: snapshot.soundEnabled,
            ready: true,
            loading: false,
          });
        } else {
          set({ ...base, account: null, story: null, ready: true, loading: false });
        }
        // 演示模式不进剧情：剧情系统整体旁路。
        useStoryStore.getState().hydrate(null);
        return;
      }

      // Bootstrap first: on a fresh browser it creates the anonymous session,
      // so the parallel public reads below do not race into 401s.
      const bootstrap = await fetchBootstrap();
      const normalized = normalizeBootstrap(bootstrap);
      // bootstrap 已带回 checkins；不再额外拉 /records（它重复返回同一批记录和全部卡包）。
      const [pois, odds, config] = await Promise.all([
        fetchPois().catch(() => POIS),
        fetchOdds().catch(() => []),
        fetchConfig().catch(() => ({ tileCrs: 'wgs84' as const, tileAttribution: 'OpenStreetMap contributors' })),
      ]);
      set({
        ...normalized,
        account: bootstrap.account ?? (await fetchAccount().catch(() => null)),
        pois: pois.length > 0 ? pois : POIS,
        odds,
        checkins: bootstrap.checkins,
        tileCrs: config.tileCrs,
        tileAttribution: config.tileAttribution,
        ready: true,
        loading: false,
      });
      // 剧情进度随 bootstrap 一起落库，剧情系统直接取用，避免读取时序竞态。
      useStoryStore.getState().hydrate(normalized.story ?? null);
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
      // 真实开包成功：通知剧情系统（服务端核验 pack_opened）。
      void useStoryStore.getState().completeCurrentStep();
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
      // 结算成功：通知剧情系统（服务端核验 pack_settled）。
      void useStoryStore.getState().completeCurrentStep();
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '结算失败。' });
    }
  },

  decompose: async (cardDefId, count = 1, currency = 'dust') => {
    const amount = Math.max(1, Math.floor(count));
    if (get().mode === 'demo') {
      const def = getCard(cardDefId);
      const dustPer = def?.rarity === 'N' ? 2 : def?.rarity === 'R' ? 6 : def?.rarity === 'SR' ? 20 : def?.rarity === 'SSR' ? 60 : def?.rarity === 'UR' ? 120 : 0;
      const fragmentPer = def?.rarity === 'N' ? 1 : def?.rarity === 'R' ? 1 : def?.rarity === 'SR' ? 2 : def?.rarity === 'SSR' ? 6 : def?.rarity === 'UR' ? 12 : 0;
      const gainedPer = currency === 'fragment' ? fragmentPer : dustPer;
      const owned = get().cards.filter((item) => item.cardDefId === cardDefId);
      const decomposable = Math.min(amount, Math.max(0, owned.length - 1));
      if (!def || gainedPer <= 0 || decomposable <= 0) {
        set({ error: '没有可分解的重复卡。' });
        return null;
      }
      const gained = gainedPer * decomposable;
      set((state) => {
        const cards = [...state.cards];
        let left = decomposable;
        for (let i = cards.length - 1; i >= 0 && left > 0; i -= 1) {
          if (cards[i].cardDefId === cardDefId) {
            cards.splice(i, 1);
            left -= 1;
          }
        }
        return {
          dust:
            currency === 'fragment'
              ? state.dust
              : state.dust.map((item) =>
                  item.poiId === 'poi-sanfang' ? { ...item, amount: item.amount + gained } : item,
                ),
          fragments: currency === 'fragment' ? state.fragments + gained : state.fragments,
          cards,
        };
      });
      await saveDemoSnapshot(demoSnapshotFrom(get()));
      return {
        card_def_id: cardDefId,
        currency,
        decomposed: decomposable,
        remaining: owned.length - decomposable,
        dust_earned: currency === 'dust' ? gained : 0,
        fragments_earned: currency === 'fragment' ? gained : 0,
      };
    }
    try {
      const result = await decomposeCard(cardDefId, amount, currency);
      if (result.dust && result.dust.length > 0) {
        set({ dust: result.dust });
      } else if (result.dust_earned > 0) {
        set((state) => ({
          dust: state.dust.map((item) =>
            item.poiId === 'poi-sanfang' ? { ...item, amount: item.amount + result.dust_earned } : item,
          ),
        }));
      }
      if (typeof result.fragments_balance === 'number') {
        set({ fragments: result.fragments_balance });
      } else if (result.fragments_earned > 0) {
        set((state) => ({ fragments: state.fragments + result.fragments_earned }));
      }
      await get().reloadCollection();
      // 分解成功：通知剧情系统（服务端核验 decompose_any）。
      void useStoryStore.getState().completeCurrentStep();
      return result;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '分解失败。' });
      return null;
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
        id: String(record.pack_id ?? record.id ?? ''),
        packType: (String(record.pack_type ?? packType) as PackInstance['packType']),
        poiId: String(record.poi_id ?? 'poi-sanfang'),
        seed: String(record.seed ?? ''),
        grantedAt: String(record.granted_at ?? new Date().toISOString()),
        status: (String(record.status ?? 'unopened') as PackInstance['status']),
        cardIds: Array.isArray(record.card_ids) ? (record.card_ids as string[]) : [],
      };
      set((state) => ({ packs: [...state.packs, pack] }));
      await get().refreshDust();
      // 兑换成功：通知剧情系统（服务端核验 exchange_any）。
      void useStoryStore.getState().completeCurrentStep();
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

  updateProfile: async (displayName, avatar) => {
    if (get().mode !== 'real') return '演示模式不能改资料';
    try {
      const account = await updateProfileApi(displayName, avatar);
      set({ account });
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : '保存资料失败';
    }
  },

  refreshDust: async () => {
    if (get().mode !== 'real') return;
    try {
      const wallet = await fetchDust();
      set({ dust: wallet.dust, fragments: wallet.fragments });
    } catch {
      // keep previous balances on transient failure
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
  getFragments: () => get().fragments,
}));

export const DEMO_PACK_COUNT = 2;
