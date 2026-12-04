// 在线层：菜总出门是主程序附属模块，存档与社交都由 edge 的 /caizong/api 提供。
// 身份只来自主程序 fz_session，本模块没有独立注册/登录，也没有 cz_session。
import { create } from 'zustand';
import { useGame, saveOf, normalizeSave } from './store';
import type { SaveData } from './types';
import { apiUrl } from './apiBase';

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
  link: null,
  currentMain: null,
  mainUrl: '',
  leaderboard: [],
  feed: [],
  set: (patch) => set(patch),
}));

/** v0.5 进度分：加入称号/集章/福签/好感/UR 奇遇，避免两端同分被 lastSeenAt 覆盖。 */
export function progressScore(s: Partial<SaveData>): number {
  const stamps = s.stamps ? Object.keys(s.stamps).length : 0;
  const affinity = s.affinity ? Object.values(s.affinity).reduce((a, b) => a + b, 0) : 0;
  return (s.stats?.trips ?? 0) * 100
    + (s.postcards?.length ?? 0) * 20
    + (s.achievements?.length ?? 0)
    + (s.title?.unlocked?.length ?? 0) * 5
    + stamps * 8
    + (s.charms?.length ?? 0) * 2
    + affinity
    + (s.urCards?.length ?? 0) * 30
    + (s.specialNotes?.length ?? 0) * 5
    + (s.stats?.hiddenTrips ?? 0) * 10
    + (s.link?.claimed?.length ?? 0) * 3;
}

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

function setStatus(patch: Partial<OnlineState>) {
  useOnline.getState().set(patch);
}

/** 把服务端存档灌进本地 store；服务端是唯一真相，本地只作缓存。 */
export function hydrateServerSave(save: SaveData) {
  suppressSync = true;
  useGame.getState().hydrateSave(normalizeSave(save));
  window.setTimeout(() => {
    suppressSync = false;
  }, 0);
}

async function pushSave(keepalive = false): Promise<void> {
  try {
    const state = useGame.getState();
    const sentDust = state.dust;
    const save = { ...saveOf(state), lastSeenAt: Date.now() };
    const data = await api<{ version: number; dust?: number }>('/api/save', {
      method: 'PUT',
      body: JSON.stringify({ save }),
      ...(keepalive ? { keepalive: true } : {}),
    });
    // 服务端按差分落主钱包并回传权威余额；请求期间本地又变了就不要覆盖。
    if (typeof data.dust === 'number' && useGame.getState().dust === sentDust) {
      useGame.setState({ dust: data.dust });
    }
    setStatus({ version: data.version, lastSyncAt: Date.now(), syncError: null });
  } catch (err) {
    // 同步失败只是暂时不同步，不能把玩家锁在门外。
    setStatus({ syncError: err instanceof Error ? err.message : '同步失败' });
  }
}

export type InitialSaveDecision = 'hydrate' | 'reset-upload' | 'upload';

/** 进入同一家店时用哪份存档：服务端有就无条件用它；本地缓存属于别的账号就清掉重开。 */
export function initialSaveDecision(
  hasServerSave: boolean,
  localMainId: string,
  currentMainId: string,
): InitialSaveDecision {
  if (hasServerSave) return 'hydrate';
  if (localMainId && currentMainId && localMainId !== currentMainId) return 'reset-upload';
  return 'upload';
}

export async function initOnline(): Promise<void> {
  setStatus({ status: 'connecting', error: null, blockCode: null, syncError: null });
  try {
    const data = await api<{
      player: { id: string; name: string };
      save: SaveData | null;
      version: number;
      link: MainLinkInfo | null;
      currentMain: CurrentMainInfo | null;
      mainUrl: string;
    }>('/api/session', { method: 'POST', body: '{}' });

    setStatus({
      status: 'online',
      playerName: data.player.name,
      version: data.version,
      error: null,
      blockCode: null,
      link: data.link ?? null,
      currentMain: data.currentMain ?? null,
      mainUrl: data.mainUrl ?? '',
    });

    const localMain = useGame.getState().link?.mainPlayerId ?? '';
    const currentMain = data.currentMain?.playerId ?? '';
    const decision = initialSaveDecision(!!data.save, localMain, currentMain);
    if (decision === 'hydrate') {
      // 同一账号只有一份真相：服务端有存档就无条件采用，本地只当缓存。
      hydrateServerSave(data.save!);
      return;
    }
    if (decision === 'reset-upload') {
      useGame.getState().resetSave();
    }
    await syncNow();
  } catch (err) {
    const apiError = err instanceof ApiError ? err : null;
    setStatus({
      status: 'error',
      error: err instanceof Error ? err.message : '无法连接服务端',
      blockCode: apiError?.code === 'login_required' ? 'login_required' : null,
    });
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

export function syncNow(keepalive = false): Promise<void> {
  if (useOnline.getState().status !== 'online') return Promise.resolve();
  if (syncInFlight) return syncInFlight;
  syncInFlight = pushSave(keepalive).finally(() => {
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
  await syncNow(keepalive);
  // 第一次都没成功就不必再等第二次超时；保留 syncError 供上层提示。
  if (useOnline.getState().syncError) return;
  await syncNow(keepalive);
}

export async function resetCloudSave(): Promise<void> {
  try {
    await api('/api/save', { method: 'DELETE', body: '{}' });
    setStatus({ version: 0 });
  } catch {
    /* 离线时忽略 */
  }
}

/** 兑换前确认本地最新进度已经落到服务端，服务端事务才能在不丢进度的基础上扣费/发奖。 */
export async function ensureSynced(): Promise<boolean> {
  await syncNow();
  return !useOnline.getState().syncError;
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
