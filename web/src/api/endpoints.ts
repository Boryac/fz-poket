import type {
  AccountProfile,
  AuthResponse,
  Bootstrap,
  CheckinLog,
  DustBalance,
  OddsTable,
  PackInstance,
  PityState,
  Poi,
  Rarity,
  GrowthConfig,
  GrowthStatus,
  GrowthSyncResult,
  ShopItem,
  ShopState,
  StoryFile,
  StoryProgress,
  StoryUnlockKey,
  UserCard,
} from '@/types';
import { ApiRequestError, api, rememberCsrfFromResponse } from './client';

const RECOVERY_KEY = 'fz-recovery-secret';
const RARITIES: Rarity[] = ['N', 'R', 'SR', 'SSR', 'UR'];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function pick<T>(record: Record<string, unknown>, camel: string, snake: string, fallback: T): T {
  const value = record[camel] ?? record[snake];
  return (value === undefined || value === null ? fallback : value) as T;
}

function toTime(value: unknown): string {
  if (typeof value === 'string' && value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  }
  if (typeof value === 'number' && value > 0) {
    const ms = value < 1_000_000_000_000 ? value * 1000 : value;
    return new Date(ms).toISOString();
  }
  return '';
}

function saveRecovery(secret: unknown) {
  if (typeof secret !== 'string' || !secret) return;
  try {
    window.localStorage.setItem(RECOVERY_KEY, secret);
  } catch {
    // ignore storage failures
  }
}

export function readRecovery(): string {
  try {
    return window.localStorage.getItem(RECOVERY_KEY) ?? '';
  } catch {
    return '';
  }
}

function normalizeAccount(raw: unknown, playerId = ''): AccountProfile {
  const record = isRecord(raw) ? raw : {};
  const username = pick(record, 'username', 'username', '');
  const recoverySecret = pick(record, 'recoverySecret', 'recovery_secret', '');
  saveRecovery(recoverySecret);
  return {
    authenticated: Boolean(record.authenticated),
    playerId: pick(record, 'playerId', 'player_id', playerId),
    username,
    displayName: pick(record, 'displayName', 'display_name', username || '未登录旅人'),
    avatar: pick(record, 'avatar', 'avatar', ''),
    recoverySecret: recoverySecret || readRecovery(),
    createdAt: toTime(pick(record, 'createdAt', 'created_at', '')),
  };
}

function normalizePoi(raw: unknown): Poi | null {
  if (!isRecord(raw)) return null;
  const level = pick<string>(raw, 'level', 'level', 'B');
  return {
    id: pick(raw, 'id', 'id', ''),
    name: pick(raw, 'name', 'name', ''),
    level: (['S', 'A', 'B'].includes(level) ? level : 'B') as Poi['level'],
    lat: Number(pick(raw, 'lat', 'lat', 0)),
    lng: Number(pick(raw, 'lng', 'lng', 0)),
    radiusM: Number(pick(raw, 'radiusM', 'radius_m', 0)),
    staySec: Number(pick(raw, 'staySec', 'stay_sec', 0)),
    dailyLimit: Number(pick(raw, 'dailyLimit', 'daily_limit', 1)),
    packType: pick<Poi['packType']>(raw, 'packType', 'pack_type', 'B'),
    theme: pick(raw, 'theme', 'theme', ''),
    needsScan: Boolean(pick(raw, 'needsScan', 'needs_scan', false)),
    volumeId: pick<Poi['volumeId']>(raw, 'volumeId', 'volume_id', 'culture-axis'),
    address: pick(raw, 'address', 'address', ''),
  };
}

function normalizePack(raw: unknown): PackInstance {
  const record = isRecord(raw) ? raw : {};
  const openedAt = pick<unknown>(record, 'openedAt', 'opened_at', undefined);
  return {
    id: pick(record, 'id', 'pack_id', ''),
    packType: pick<PackInstance['packType']>(record, 'packType', 'pack_type', 'B'),
    poiId: pick(record, 'poiId', 'poi_id', ''),
    seed: pick(record, 'seed', 'seed', ''),
    grantedAt: toTime(pick(record, 'grantedAt', 'granted_at', '')),
    openedAt: openedAt ? toTime(openedAt) : undefined,
    status: pick<PackInstance['status']>(record, 'status', 'status', 'unopened'),
    cardIds: pick<string[]>(record, 'cardIds', 'card_ids', []),
  };
}

function normalizeUserCard(raw: unknown): UserCard {
  const record = isRecord(raw) ? raw : {};
  const cardDefId = pick(record, 'cardDefId', 'card_def_id', '');
  return {
    id: pick(record, 'id', 'id', `real-${cardDefId}`),
    packId: pick(record, 'packId', 'pack_id', ''),
    cardDefId,
    poiId: pick(record, 'poiId', 'poi_id', ''),
    obtainedAt: toTime(pick(record, 'obtainedAt', 'obtained_at', '')),
    source: pick<UserCard['source']>(record, 'source', 'source', 'pack'),
    isNew: Boolean(pick(record, 'isNew', 'is_new', false)),
    settled: Boolean(pick(record, 'settled', 'settled', true)),
    count: Number(pick(record, 'count', 'count', 1)) || 1,
  };
}

function normalizeCheckin(raw: unknown): CheckinLog {
  const record = isRecord(raw) ? raw : {};
  const completedAt = pick<unknown>(record, 'completedAt', 'completed_at', undefined);
  return {
    id: pick(record, 'id', 'id', ''),
    poiId: pick(record, 'poiId', 'poi_id', ''),
    startedAt: toTime(pick(record, 'startedAt', 'started_at', '')),
    completedAt: completedAt ? toTime(completedAt) : undefined,
    result: pick<CheckinLog['result']>(record, 'result', 'result', 'pending'),
    failReason: pick(record, 'failReason', 'fail_reason', '') || undefined,
    staySec: Number(pick(record, 'staySec', 'stay_sec', 0)) || undefined,
  };
}

function normalizeDust(raw: unknown): DustBalance {
  const record = isRecord(raw) ? raw : {};
  return {
    poiId: pick(record, 'poiId', 'poi_id', ''),
    amount: Number(pick(record, 'amount', 'amount', 0)),
  };
}

function normalizePity(raw: unknown): PityState {
  const record = isRecord(raw) ? raw : {};
  return {
    packType: pick<PityState['packType']>(record, 'packType', 'pack_type', 'S'),
    packsSinceSsr: Number(pick(record, 'packsSinceSsr', 'packs_since_ssr', 0)),
  };
}

function normalizeBootstrap(raw: unknown): Bootstrap {
  const record = isRecord(raw) ? raw : {};
  // App 挂载时的 bootstrap 就落 token：消除「首个写请求裸奔」窗口
  //（init 的 bootstrap 走 GET skipBootstrap，不经 ensureCsrf）。
  rememberCsrfFromResponse(raw);
  const playerId = pick(record, 'playerId', 'player_id', '');
  const account = normalizeAccount(record.account, playerId);
  const caizongRaw = isRecord(record.caizong) ? record.caizong : null;
  return {
    playerId,
    mode: 'real',
    configVersion: pick(record, 'configVersion', 'config_version', ''),
    dust: (Array.isArray(record.dust) ? record.dust : []).map(normalizeDust),
    fragments: Number(record.fragments ?? 0),
    caizong: caizongRaw
      ? {
          linked: Boolean(caizongRaw.linked),
          trips: Number(caizongRaw.trips ?? 0),
          postcards: Number(caizongRaw.postcards ?? 0),
          stamps: Number(caizongRaw.stamps ?? 0),
          achievements: Number(caizongRaw.achievements ?? 0),
          shopLevel: Number(caizongRaw.shopLevel ?? 1),
        }
      : undefined,
    packs: (Array.isArray(record.packs) ? record.packs : []).map(normalizePack),
    cards: (Array.isArray(record.cards) ? record.cards : []).map(normalizeUserCard),
    pity: (Array.isArray(record.pity) ? record.pity : []).map(normalizePity),
    checkins: (Array.isArray(record.checkins) ? record.checkins : []).map(normalizeCheckin),
    daily: isRecord(record.daily) ? (record.daily as Record<string, number>) : {},
    account,
    story: normalizeStoryProgress(record.story),
  };
}

const STORY_UNLOCK_KEYS: readonly StoryUnlockKey[] = ['open', 'collection', 'shop', 'exchange', 'battle', 'growth'];

function normalizeStoryProgress(raw: unknown): StoryProgress | undefined {
  if (!isRecord(raw)) return undefined;
  const unlocks = Array.isArray(raw.unlocks)
    ? (raw.unlocks as unknown[]).filter(
        (key): key is StoryUnlockKey => typeof key === 'string' && STORY_UNLOCK_KEYS.includes(key as StoryUnlockKey),
      )
    : [];
  return {
    actId: typeof raw.actId === 'string' ? raw.actId : '',
    beat: Number(raw.beat ?? 0) || 0,
    skipped: Boolean(raw.skipped),
    steps: Array.isArray(raw.steps) ? (raw.steps as unknown[]).filter((id): id is string => typeof id === 'string') : [],
    unlocks,
  };
}

export async function fetchStory(): Promise<StoryFile> {
  const value = await api.getStory();
  if (!isRecord(value) || !Array.isArray(value.acts)) {
    throw new Error('剧情内容格式不对');
  }
  return value as unknown as StoryFile;
}

export interface StoryProgressResult {
  story: StoryProgress;
  granted: string[];
}

export async function putStoryProgress(actId: string, beat: number): Promise<StoryProgressResult> {
  const value = await api.putStoryProgress(actId, beat);
  const record = isRecord(value) ? value : {};
  const story = normalizeStoryProgress(record.story);
  if (!story) throw new Error('剧情进度格式不对');
  return {
    story,
    granted: Array.isArray(record.granted) ? (record.granted as string[]) : [],
  };
}

export interface StoryStepResult {
  completed: boolean;
  already: boolean;
  granted: string[];
  story: StoryProgress;
}

export async function completeStoryStep(stepId: string): Promise<StoryStepResult> {
  const value = await api.completeStoryStep(stepId);
  const record = isRecord(value) ? value : {};
  const story = normalizeStoryProgress(record.story);
  if (!story) throw new Error('剧情进度格式不对');
  return {
    completed: Boolean(record.completed),
    already: Boolean(record.already),
    granted: Array.isArray(record.granted) ? (record.granted as string[]) : [],
    story,
  };
}

export async function skipStory(): Promise<StoryProgress> {
  const value = await api.skipStory();
  const story = normalizeStoryProgress(isRecord(value) ? value.story : value);
  if (!story) throw new Error('剧情进度格式不对');
  return story;
}

export async function fetchBootstrap(): Promise<Bootstrap> {
  let raw: unknown;
  try {
    raw = await api.getBootstrap();
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) {
      const session = await api.createSession();
      if (isRecord(session)) saveRecovery(session.recoverySecret ?? session.recovery_secret);
      raw = await api.getBootstrap();
    } else {
      throw error;
    }
  }
  return normalizeBootstrap(raw);
}

export async function fetchPois(): Promise<Poi[]> {
  const value = await api.getPois();
  const list = Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.pois) ? value.pois : [];
  return list.map(normalizePoi).filter((poi): poi is Poi => Boolean(poi?.id));
}

export async function fetchCollection(): Promise<UserCard[]> {
  const value = await api.getCollection();
  const list = Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.cards) ? value.cards : [];
  return list.map(normalizeUserCard).filter((card) => card.cardDefId);
}

export async function fetchOdds(): Promise<OddsTable[]> {
  const value = await api.getOdds();
  if (Array.isArray(value)) return value as OddsTable[];
  if (!isRecord(value) || !isRecord(value.packs)) return [];
  return Object.entries(value.packs).map(([packType, raw]) => {
    const record = isRecord(raw) ? raw : {};
    const weights = isRecord(record.weights) ? record.weights : {};
    const counts = Object.fromEntries(
      RARITIES.map((rarity) => {
        const weight = Number(weights[rarity] ?? 0);
        return [rarity, Math.round(weight * 1000) / 10];
      }),
    ) as Record<Rarity, number>;
    return {
      packType: packType as OddsTable['packType'],
      name: String(record.name ?? packType),
      counts,
      guaranteedRPlus: Boolean(record.guaranteedRPlus ?? record.guaranteed_r_plus),
      pity10Ssr: Boolean(record.pity10Ssr ?? record.pity_10_ssr),
      note: typeof record.note === 'string' ? record.note : undefined,
    };
  });
}

export async function fetchRecords(): Promise<CheckinLog[]> {
  const value = await api.getRecords();
  const list = Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.checkins) ? value.checkins : [];
  return list.map(normalizeCheckin);
}

export async function fetchLeaderboard(): Promise<unknown[]> {
  const value = await api.getLeaderboard();
  if (Array.isArray(value)) return value;
  return isRecord(value) && Array.isArray(value.entries) ? value.entries : [];
}

export async function createCheckin(poiId: string, samples?: unknown[]): Promise<CheckinLog> {
  const value = await api.createCheckin(poiId, samples);
  return normalizeCheckin(value);
}

export async function completeCheckin(id: string, samples?: unknown[]): Promise<void> {
  const value = await api.completeCheckin(id, samples);
  if (isRecord(value) && value.code === 'checkin_invalid') {
    throw new Error(typeof value.message === 'string' ? value.message : '停留校验未通过');
  }
}

export async function openPack(id: string) {
  const value = await api.openPack(id);
  // 兼容滚动更新期间尚未返回入库摘要的旧服务。
  const settlement = isRecord(value) && isRecord(value.settlement)
    ? normalizeSettlement(value.settlement)
    : await settlePack(id, {});
  if (!settlement.settled) throw new Error('入库尚未完成，请重试');
  return { pack: normalizePack(value), settlement };
}

export interface SettledCard {
  card_def_id: string;
  name: string;
  rarity: string;
  is_new: boolean;
  dust: number;
}

export interface SettleResult {
  settled: boolean;
  dust_earned: number;
  new_cards: SettledCard[];
  duplicates: SettledCard[];
}

export async function settlePack(id: string, body: unknown): Promise<SettleResult> {
  return normalizeSettlement(await api.settlePack(id, body));
}

function normalizeSettlement(value: unknown): SettleResult {
  const record = isRecord(value) ? value : {};
  return {
    settled: Boolean(pick(record, 'settled', 'settled', false)),
    dust_earned: Number(pick(record, 'dust_earned', 'dust_earned', 0) ?? 0),
    new_cards: Array.isArray(record.new_cards) ? (record.new_cards as SettledCard[]) : [],
    duplicates: Array.isArray(record.duplicates) ? (record.duplicates as SettledCard[]) : [],
  };
}

export interface DecomposeResult {
  card_def_id: string;
  currency: 'dust' | 'fragment';
  decomposed: number;
  remaining: number;
  dust_earned: number;
  fragments_earned: number;
  fragments_balance?: number;
  dust?: { poiId: string; amount: number }[];
}

export async function decomposeCard(
  cardDefId: string,
  count = 1,
  currency: 'dust' | 'fragment' = 'dust',
): Promise<DecomposeResult> {
  const value = (await api.decomposeCard(cardDefId, count, currency)) as Record<string, unknown>;
  const dust = Array.isArray(value.dust)
    ? (value.dust as unknown[]).map((item) => {
        const record = isRecord(item) ? item : {};
        return { poiId: String(record.poiId ?? record.poi_id ?? ''), amount: Number(record.amount ?? 0) };
      })
    : undefined;
  return {
    card_def_id: String(value.card_def_id ?? cardDefId),
    currency: value.currency === 'fragment' ? 'fragment' : 'dust',
    decomposed: Number(value.decomposed ?? 1),
    remaining: Number(value.remaining ?? 0),
    dust_earned: Number(value.dust_earned ?? 0),
    fragments_earned: Number(value.fragments_earned ?? 0),
    fragments_balance: value.fragments_balance === undefined ? undefined : Number(value.fragments_balance),
    dust,
  };
}

export interface ExchangePackResult {
  pack_id: string;
  pack_type: string;
  poi_id: string;
  seed: string;
  granted_at: string;
  status: string;
  card_ids: string[];
}

export async function exchangePack(packType: 'S' | 'A' | 'B', poiId = 'poi-sanfang'): Promise<ExchangePackResult> {
  return api.exchangePack(packType, poiId) as Promise<ExchangePackResult>;
}

export async function fetchAccount(): Promise<AccountProfile> {
  const value = await api.getAccount();
  return normalizeAccount(value);
}

export async function updateProfile(displayName: string, avatar: string): Promise<AccountProfile> {
  return normalizeAccount(await api.updateProfile(displayName, avatar));
}

export interface RuntimeConfig {
  tileCrs: 'wgs84' | 'gcj02';
  tileAttribution: string;
}

export async function fetchConfig(): Promise<RuntimeConfig> {
  const value = await api.getConfig();
  const record = isRecord(value) ? value : {};
  return {
    tileCrs: record.tileCrs === 'gcj02' ? 'gcj02' : 'wgs84',
    tileAttribution: String(record.tileAttribution ?? 'OpenStreetMap contributors'),
  };
}

export async function fetchDust(): Promise<{ dust: DustBalance[]; fragments: number }> {
  const value = await api.getDust();
  const record = isRecord(value) ? value : {};
  const list = Array.isArray(record.dust) ? record.dust : [];
  return { dust: list.map(normalizeDust), fragments: Number(record.fragments ?? 0) };
}

function normalizeAuth(value: unknown): AuthResponse {
  const record = isRecord(value) ? value : {};
  rememberCsrfFromResponse(value);
  return { account: normalizeAccount(record.account), csrfToken: typeof record.csrfToken === 'string' ? record.csrfToken : undefined };
}

export async function registerAccount(username: string, password: string): Promise<AuthResponse> {
  return normalizeAuth(await api.register(username, password));
}

export async function loginAccount(username: string, password: string): Promise<AuthResponse> {
  return normalizeAuth(await api.login(username, password));
}

export async function logoutAccount(): Promise<void> {
  await api.logout();
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await api.changePassword(currentPassword, newPassword);
}

export function readDustTotal(balances: DustBalance[]): number {
  return balances.reduce((sum, item) => sum + item.amount, 0);
}

export const RARITY_ORDER: Rarity[] = RARITIES;

function normalizeShop(raw: unknown): ShopState {
  const record = isRecord(raw) ? raw : {};
  const items = Array.isArray(record.items) ? record.items : [];
  return {
    configVersion: typeof record.configVersion === 'string' ? record.configVersion : '',
    items: items
      .filter(isRecord)
      .map((item) => ({
        id: String(item.id ?? ''),
        name: String(item.name ?? ''),
        description: String(item.description ?? ''),
        price: Number(item.price ?? 0),
        icon: String(item.icon ?? ''),
        effect: isRecord(item.effect)
          ? {
              type: item.effect.type === 'dustBonus' ? 'dustBonus' : 'luckBoost',
              multiplier: Number(item.effect.multiplier ?? 0) || undefined,
              dustBonusPct: Number(item.effect.dustBonusPct ?? 0) || undefined,
            } as ShopItem['effect']
          : ({ type: 'luckBoost' } as ShopItem['effect']),
      }))
      .filter((item) => item.id),
    inventory: isRecord(record.inventory)
      ? Object.fromEntries(Object.entries(record.inventory).map(([key, value]) => [key, Number(value) || 0]))
      : {},
    dust: Number(record.dust ?? 0),
  };
}

export async function fetchShop(): Promise<ShopState> {
  return normalizeShop(await api.getShop());
}

export async function purchaseShopItem(itemId: string): Promise<ShopState> {
  const value = await api.purchaseShopItem(itemId);
  const record = isRecord(value) ? value : {};
  // Purchase response contains only inventory/dust; keep the catalog locally.
  return normalizeShop({ items: [], ...record });
}

export async function fetchGrowthConfig(): Promise<GrowthConfig> {
  const value = await api.getGrowthConfig();
  return {
    url: typeof value?.url === 'string' && value.url ? value.url : '/caizong/',
    available: Boolean(value?.available),
  };
}

export async function fetchGrowthStatus(): Promise<GrowthStatus> {
  return api.getGrowthStatus();
}

export async function syncGrowth(): Promise<GrowthSyncResult> {
  return api.syncGrowth();
}

export interface DivinationStatus {
  today: string;
  threwToday: boolean;
  todayResult?: 'shengbei' | 'xiaobei' | 'yinbei';
  streakDays: number;
  packBoostActive: boolean;
  battleBoostActive: boolean;
  easterEggTriggeredToday: boolean;
}

export interface DivinationLogEntry {
  id: string;
  day: string;
  result: 'shengbei' | 'xiaobei' | 'yinbei';
  triggerMode: string;
  rewardGranted: string;
  easterEgg: boolean;
  createdAt: number;
}

export interface DivinationPayload {
  status: DivinationStatus;
  entry?: DivinationLogEntry;
  history: DivinationLogEntry[];
}

function normalizeDivinationStatus(raw: unknown): DivinationStatus {
  const r = isRecord(raw) ? raw : {};
  const tr = r.today_result ?? r.todayResult;
  return {
    today: typeof r.today === 'string' ? r.today : '',
    threwToday: Boolean(r.threw_today ?? r.threwToday),
    todayResult: tr === 'shengbei' || tr === 'xiaobei' || tr === 'yinbei' ? tr : undefined,
    streakDays: Number(r.streak_days ?? r.streakDays ?? 0),
    packBoostActive: Boolean(r.pack_boost_active ?? r.packBoostActive),
    battleBoostActive: Boolean(r.battle_boost_active ?? r.battleBoostActive),
    easterEggTriggeredToday: Boolean(r.easter_egg_triggered_today ?? r.easterEggTriggeredToday),
  };
}

function normalizeDivinationHistory(raw: unknown): DivinationLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const r = isRecord(item) ? item : {};
    const res = r.result;
    return {
      id: String(r.id ?? ''),
      day: String(r.day ?? ''),
      result: res === 'shengbei' || res === 'xiaobei' || res === 'yinbei' ? res : 'yinbei',
      triggerMode: String(r.trigger_mode ?? r.triggerMode ?? 'button'),
      rewardGranted: String(r.reward_granted ?? r.rewardGranted ?? ''),
      easterEgg: Boolean(r.easter_egg ?? r.easterEgg),
      createdAt: Number(r.created_at ?? r.createdAt ?? 0),
    };
  });
}

export async function fetchDivinationStatus(): Promise<DivinationPayload> {
  const value = await api.getDivinationStatus();
  const r = isRecord(value) ? value : {};
  return {
    status: normalizeDivinationStatus(r.status),
    history: normalizeDivinationHistory(r.history),
  };
}

export async function throwDivination(
  triggerMode: 'shake' | 'flip' | 'button',
): Promise<DivinationPayload> {
  const value = await api.throwDivination(triggerMode);
  const r = isRecord(value) ? value : {};
  const entryList = r.entry ? normalizeDivinationHistory([r.entry]) : [];
  return {
    status: normalizeDivinationStatus(r.status),
    entry: entryList[0],
    history: normalizeDivinationHistory(r.history),
  };
}
