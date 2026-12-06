// 在线层：菜总出门是主程序附属模块，存档与社交都由 edge 的 /caizong/api 提供。
// 身份只来自主程序 fz_session，本模块没有独立注册/登录，也没有 cz_session。
import { create } from 'zustand';
import { useGame, saveOf, normalizeSave } from './store';
import type { SaveData } from './types';
import { apiUrl } from './apiBase';
import { newRequestId } from './ids';
import { migrateHomeMarkers } from './homeMarkers';

export type OnlineStatus = 'offline' | 'connecting' | 'online' | 'error';

export interface LeaderboardRow {
  rank: number;
  name: string;
  postcards: number;
  achievements: number;
  trips: number;
  shopLevel: number;
}

export interface FeedRow {
  id: number;
  playerName: string;
  kind: string;
  text: string;
  createdAt: number;
}

export interface MainLinkInfo {
  mainPlayerId: string;
  mainName: string;
  linkedAt: number;
}

export interface CurrentMainInfo {
  playerId: string;
  displayName: string;
  authenticated: boolean;
}

interface OnlineState {
  status: OnlineStatus;
  playerName: string;
  version: number;
  lastSyncAt: number | null;
  error: string | null;
  /** 会话被拒：当前浏览器没有已登录的主程序账号。 */
  blockCode: 'login_required' | null;
  /** 后台同步失败不锁界面，只在状态条提示。 */
  syncError: string | null;
  /** 主程序 CSRF 令牌（session 下发），调用受保护的主程序接口时携带。 */
  csrfToken: string;
  /** 当前小店对应的主程序账号（即本模块唯一身份）。 */
  link: MainLinkInfo | null;
  /** 浏览器当前主程序会话身份（与 link 始终一致）。 */
  currentMain: CurrentMainInfo | null;
  mainUrl: string;
  leaderboard: LeaderboardRow[];
  feed: FeedRow[];
  set: (patch: Partial<OnlineState>) => void;
}

export const useOnline = create<OnlineState>()((set) => ({
  status: 'offline',
  playerName: '',
  version: 0,
  lastSyncAt: null,
  error: null,
  blockCode: null,
  syncError: null,
  csrfToken: '',
  link: null,
  currentMain: null,
  mainUrl: '',
  leaderboard: [],
  feed: [],
  set: (patch) => set(patch),
}));

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    let code = '';
    try {
      const body = (await res.json()) as { error?: string; code?: string; message?: string };
      if (body.message) message = body.message;
      else if (body.error) message = body.error;
      if (body.code) code = body.code;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, message, code);
  }
  return (await res.json()) as T;
}

let syncTimer: number | null = null;
let syncInFlight: Promise<void> | null = null;
let suppressSync = false;
// 最近一次成功落盘的存档内容；与当前内容一致就不再发 PUT。
let syncedContent = '';
let syncedContentNoAnchor = '';
let syncedAt = 0;
let idleTimer: number | null = null;
// 客户端最近一次看到/确认的服务端余额；PUT 以此为收入差分基线，
// 避免主程序已在服务端扣费后，滞后的 iframe 用旧值把余额记回。
let serverDust = 0;
let serverFragments = 0;
/** 只有草圃锚点在变时，最多这么久落一次盘；切后台/退出前 flushNow 会强制落盘。 */
const IDLE_SYNC_MS = 60_000;

interface SyncOptions {
  /** 强制落盘：不受空闲节流（切后台、退出前、兑换前）。 */
  force?: boolean;
  /** 页面即将卸载时仍要把请求发完。 */
  keepalive?: boolean;
}

function setStatus(patch: Partial<OnlineState>) {
  useOnline.getState().set(patch);
}

/** 服务端权威余额到达时同步差分基线（兑换、邮件领取等非存档接口）。 */
export function setServerWallet(dust?: number, fragments?: number): void {
  if (typeof dust === 'number') serverDust = dust;
  if (typeof fragments === 'number') serverFragments = fragments;
}

/** 把服务端存档灌进本地 store；服务端是唯一真相，本地只作缓存。 */
export function hydrateServerSave(save: SaveData) {
  const normalized = normalizeSave(save);
  serverDust = normalized.dust;
  serverFragments = normalized.fragments;
  suppressSync = true;
  useGame.getState().hydrateSave(normalized);
  window.setTimeout(() => {
    suppressSync = false;
  }, 0);
}

/**
 * 存档内容指纹：lastSeenAt 每次发送都是当前时间，不计入；
 * dropAnchor 时再排除草圃锚点（每个 tick 都会被推进）。
 */
function contentKey(save: SaveData, dropAnchor = false): string {
  const copy: Record<string, unknown> = { ...save, lastSeenAt: 0 };
  if (dropAnchor && save.cloverPatch) copy.cloverPatch = { ...save.cloverPatch, updatedAt: 0 };
  return JSON.stringify(copy);
}

/** 新会话（或重连）开始：之前记的「已落盘内容」不再对应当前存档。 */
export function resetSyncTracking(): void {
  syncedContent = '';
  syncedContentNoAnchor = '';
  syncedAt = 0;
  serverDust = 0;
  serverFragments = 0;
  if (idleTimer != null) window.clearTimeout(idleTimer);
  idleTimer = null;
}

async function pushSave(save: SaveData, key: string, keyNoAnchor: string, keepalive: boolean): Promise<void> {
  try {
    const state = useGame.getState();
    const sentDust = state.dust;
    const sentFragments = state.fragments;
    const data = await api<{ version: number; dust?: number; fragments?: number }>('/api/save', {
      method: 'PUT',
      body: JSON.stringify({
        save: { ...save, lastSeenAt: Date.now() },
        // 服务端以「本次上传值 − 客户端上次确认值」计算真实收支，
        // 这样主程序扣费后旧 iframe 的存档不会把余额记回。
        baseDust: serverDust,
        baseFragments: serverFragments,
      }),
      keepalive,
    });
    syncedContent = key;
    syncedContentNoAnchor = keyNoAnchor;
    syncedAt = Date.now();
    // 服务端按差分落共享钱包并回传权威余额；请求期间本地又变了就不要覆盖。
    // 余额没变就不 setState：任何 set 都会触发 subscribe → scheduleSync，
    // 否则每次成功响应都会再排队一次保存，形成约 200ms 一轮的存档循环。
    let walletChanged = false;
    if (typeof data.dust === 'number') {
      serverDust = data.dust;
      if (data.dust !== sentDust) {
        if (useGame.getState().dust === sentDust) {
          useGame.setState({ dust: data.dust });
        }
        walletChanged = true;
      }
    }
    if (typeof data.fragments === 'number') {
      serverFragments = data.fragments;
      if (data.fragments !== sentFragments) {
        if (useGame.getState().fragments === sentFragments) {
          useGame.setState({ fragments: data.fragments });
        }
        walletChanged = true;
      }
    }
    if (walletChanged) {
      const next = useGame.getState();
      notifyParentDust(next.dust, next.fragments);
    }
    setStatus({ version: data.version, lastSyncAt: Date.now(), syncError: null });
  } catch (err) {
    // 同步失败只是暂时不同步，不能把玩家锁在门外。
    setStatus({ syncError: err instanceof Error ? err.message : '同步失败' });
  }
}

export type InitialSaveDecision = 'hydrate' | 'upload';

/** 进入同一家店时用哪份存档：服务端有就无条件用它；服务端没有则上传当前空档。 */
export function initialSaveDecision(hasServerSave: boolean): InitialSaveDecision {
  return hasServerSave ? 'hydrate' : 'upload';
}

function notifyParentDust(dust: number, fragments?: number): void {
  if (window.parent === window) return;
  window.parent.postMessage({ type: 'caizong:dust', dust, fragments }, window.location.origin);
}

export interface SessionData {
  player: { id: string; name: string };
  save: SaveData | null;
  version: number;
  link: MainLinkInfo | null;
  currentMain: CurrentMainInfo | null;
  mainUrl: string;
  linkSnapshot?: unknown;
  csrfToken?: string;
}

/**
 * 单次 session 启动：服务端一次返回存档 + 主程序快照 + 联动目录，
 * 客户端不再额外请求 /link/snapshot，也不读任何本地存档。
 */
export async function initOnline(): Promise<SessionData | null> {
  resetSyncTracking();
  setStatus({ status: 'connecting', error: null, blockCode: null, syncError: null });
  try {
    const data = await api<SessionData>('/api/session', { method: 'POST', body: '{}' });

    setStatus({
      status: 'online',
      playerName: data.player.name,
      version: data.version,
      error: null,
      blockCode: null,
      csrfToken: data.csrfToken ?? '',
      link: data.link ?? null,
      currentMain: data.currentMain ?? null,
      mainUrl: data.mainUrl ?? '',
    });

	// 旧版 localStorage 的墙满标记/心情日志一次性迁入存档字段（幂等，随存档同步）。
	if (initialSaveDecision(!!data.save) === 'hydrate') {
		const migrated = migrateHomeMarkers(data.save!);
		hydrateServerSave(migrated.save);
	} else {
		const migrated = migrateHomeMarkers(saveOf(useGame.getState()));
		if (migrated.changed) {
			useGame.setState({ ...migrated.save, booted: true });
		}
		await syncNow();
	}
	return data;
  } catch (err) {
    const apiError = err instanceof ApiError ? err : null;
    setStatus({
      status: 'error',
      error: err instanceof Error ? err.message : '无法连接服务端',
      blockCode: apiError?.code === 'login_required' ? 'login_required' : null,
    });
    return null;
  }
}

export function scheduleSync(): void {
  if (suppressSync || useOnline.getState().status !== 'online') return;
  if (syncTimer) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    void syncNow();
  }, 200);
}

export function syncNow(options: SyncOptions = {}): Promise<void> {
  if (useOnline.getState().status !== 'online') return Promise.resolve();
  if (syncInFlight) return syncInFlight;
  const save = saveOf(useGame.getState());
  const key = contentKey(save);
  if (key === syncedContent) return Promise.resolve();
  const keyNoAnchor = contentKey(save, true);
  if (!options.force && keyNoAnchor === syncedContentNoAnchor && Date.now() - syncedAt < IDLE_SYNC_MS) {
    if (idleTimer == null) {
      idleTimer = window.setTimeout(() => {
        idleTimer = null;
        void syncNow();
      }, IDLE_SYNC_MS - (Date.now() - syncedAt));
    }
    return Promise.resolve();
  }
  if (idleTimer != null) {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
  syncInFlight = pushSave(save, key, keyNoAnchor, !!options.keepalive).finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

/** 退出/切后台前把最新存档推上去，确保主程序读到的数字不滞后。 */
export async function flushNow(keepalive = false): Promise<void> {
  if (syncTimer) {
    window.clearTimeout(syncTimer);
    syncTimer = null;
  }
  await syncNow({ force: true, keepalive });
  // 第一次都没成功就不必再等第二次超时；保留 syncError 供上层提示。
  if (useOnline.getState().syncError) return;
  await syncNow({ force: true, keepalive });
}

/** 兑换前确认本地最新进度已经落到服务端，服务端事务才能在不丢进度的基础上扣费/发奖。 */
export async function ensureSynced(): Promise<boolean> {
  await syncNow({ force: true });
  return !useOnline.getState().syncError;
}

export type FragmentExchangeDirection = 'dust-to-fragments' | 'fragments-to-dust';

export interface FragmentExchangeResult {
  dust: number;
  fragments: number;
  rate: number;
  already: boolean;
}

/**
 * 尘/碎片兑换：走主程序服务端 /api/v1/fragments/exchange，
 * 扣费、发奖、账本与幂等都在服务端；客户端只应用服务端返回的权威余额，
 * 不再本地扣款（服务端失败时不落本地奖励）。
 */
export async function exchangeFragments(
  direction: FragmentExchangeDirection,
  count: number,
): Promise<FragmentExchangeResult | null> {
  if (count <= 0) return null;
  // 兑换前先落档，服务端在最新进度上扣费。
  if (!(await ensureSynced())) {
    setStatus({ syncError: '存档还没同步上，稍后再试' });
    return null;
  }
  const csrf = useOnline.getState().csrfToken;
  try {
    const res = await fetch('/api/v1/fragments/exchange', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
      body: JSON.stringify({ direction, count, requestId: newRequestId() }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setStatus({ syncError: body.error ?? `兑换失败 (${res.status})` });
      return null;
    }
    const data = (await res.json()) as FragmentExchangeResult;
    setServerWallet(data.dust, data.fragments);
    useGame.setState({ dust: data.dust, fragments: data.fragments });
    notifyParentDust(data.dust, data.fragments);
    setStatus({ syncError: null });
    return data;
  } catch (err) {
    setStatus({ syncError: err instanceof Error ? err.message : '兑换失败' });
    return null;
  }
}

/** 用坊巷尘换碎片（服务端权威）。 */
export async function buyFragments(count = 1): Promise<boolean> {
  return (await exchangeFragments('dust-to-fragments', count)) !== null;
}

/** 用碎片换坊巷尘（服务端权威）。 */
export async function sellFragments(count = 1): Promise<boolean> {
  return (await exchangeFragments('fragments-to-dust', count)) !== null;
}

export async function refreshCommunity(): Promise<void> {
  try {
    const [board, feed] = await Promise.all([
      api<{ rows: LeaderboardRow[] }>('/api/leaderboard'),
      api<{ rows: FeedRow[] }>('/api/feed'),
    ]);
    setStatus({ leaderboard: board.rows, feed: feed.rows });
  } catch (err) {
    setStatus({ error: err instanceof Error ? err.message : '社区数据加载失败' });
  }
}

export async function postFeedEvent(kind: string, text: string, rarity?: string): Promise<void> {
  if (useOnline.getState().status !== 'online') return;
  try {
    await api('/api/feed', { method: 'POST', body: JSON.stringify({ kind, text, rarity }) });
  } catch {
    /* 社区动态失败不影响游戏 */
  }
}

// 每次存档变化都排队同步（离线时自动跳过）
useGame.subscribe(() => {
  if (useGame.getState().booted) scheduleSync();
});

// 切后台/关闭页面前尽量把最后一步写上去，避免主程序读到旧数字。
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void flushNow(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushNow(true);
  });
}
