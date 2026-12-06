// 主程序联动：账号状态、只读快照、里程碑奖励与双向兑换。
// 菜总存档与主程序经济同一进程、同一 SQLite：兑换由服务端在单一事务里扣费发货，
// 客户端只 hydrate 服务端返回的存档，不再本地扣款/回滚。
import { create } from 'zustand';
import { apiUrl } from './apiBase';
import { featureNotify } from './featureHooks';
import { UR_CARD_BY_ID } from './data';
import { useGame } from './store';
import type { SaveData } from './types';
import { useOnline, flushNow, ensureSynced, hydrateServerSave } from './online';
import { newRequestId } from './ids';
import { dailyRewardDue, eligibleMilestones } from './linkLogic';

export interface LinkReward {
  kind: 'dust' | 'clover' | 'meal' | 'item';
  id?: string;
  qty: number;
}

export interface MainMilestone {
  id: string;
  need: number;
  reward: LinkReward;
}

export interface CzMilestone {
  id: string;
  metric: 'trips' | 'postcards' | 'stamps' | 'special';
  need: number;
  dust: number;
}

export interface LinkPackage {
  id: string;
  direction: 'main-to-cz' | 'cz-to-main';
  name: string;
  desc: string;
  costMainDust?: number;
  costCzDust?: number;
  costClover?: number;
  reward: LinkReward;
  dailyMetric: string;
  dailyLimit: number;
}

export interface LinkCatalog {
  mainToCz: {
    milestones: MainMilestone[];
    dailyReward: LinkReward;
    packages: LinkPackage[];
  };
  czToMain: {
    milestones: CzMilestone[];
    dailyDust: number;
    packages: LinkPackage[];
  };
  daily: {
    mainDustUsed: number;
    mainDustLimit: number;
    czCharmUsed: number;
    czCharmLimit: number;
    czCloverUsed: number;
    czCloverLimit: number;
  };
}

export interface MainSnapshot {
  playerId: string;
  displayName: string;
  authenticated: boolean;
  uniqueCards: number;
  cardIds: string[];
  dustTotal: number;
  checkins: number;
  checkinsToday: boolean;
  packsOpened: number;
  luckyCharms: number;
  updatedAt: number;
}

export interface LinkSnapshot {
  main: MainSnapshot;
  catalog: LinkCatalog;
  link: { mainPlayerId: string; mainName: string; linkedAt: number } | null;
  currentMain: { playerId: string; displayName: string; authenticated: boolean } | null;
}

interface LinkState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  snapshot: LinkSnapshot | null;
  error: string | null;
  lastSyncAt: number;
  pendingPackage: string | null;
  set: (patch: Partial<LinkState>) => void;
}

export const useLink = create<LinkState>()((set) => ({
  status: 'idle',
  snapshot: null,
  error: null,
  lastSyncAt: 0,
  pendingPackage: null,
  set: (patch) => set(patch),
}));

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      if (body.message) message = body.message;
      else if (body.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

function localDay(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fallbackMainUrl(): string {
  if (window.location.pathname.startsWith('/caizong')) {
    return new URL('/play/map', window.location.origin).toString();
  }
  const url = new URL(window.location.href);
  url.port = '8080';
  url.pathname = '/play/map';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function mainUrl(): string {
  return useOnline.getState().mainUrl || fallbackMainUrl();
}

/** 返回主程序：先把最新存档推上去，再交给父页面切路由。 */
export function exitToMain(): void {
  void (async () => {
    const target = mainUrl();
    await Promise.race([
      flushNow(),
      new Promise((resolve) => window.setTimeout(resolve, 1500)),
    ]);
    if (window.parent !== window) {
      let parentOrigin = window.location.origin;
      try {
        if (document.referrer) parentOrigin = new URL(document.referrer).origin;
      } catch {
        /* keep current origin */
      }
      window.parent.postMessage({ type: 'caizong:back-to-main' }, parentOrigin);
      window.setTimeout(() => {
        try {
          window.top?.location.assign(target);
        } catch {
          window.location.assign(target);
        }
      }, 3000);
      return;
    }
    window.location.assign(target);
  })();
}

/** 应用主程序 → 菜总奖励；用 save.link.claimed 幂等。 */
function applyMainRewards(snapshot: LinkSnapshot): void {
  const state = useGame.getState();
  const main = snapshot.main;
  // 只承认当前小店绑定账号的快照；换账号的数据绝不写进这家店。
  const boundMain = useOnline.getState().link?.mainPlayerId;
  if (!boundMain || boundMain !== main.playerId) return;
  const claimed = new Set(state.link?.claimed ?? []);
  const eligible = eligibleMilestones(snapshot.catalog.mainToCz.milestones, main.uniqueCards, claimed);
  const newClaims = eligible.map((milestone) => milestone.id);
  const rewards = eligible.map((milestone) => milestone.reward);
  const today = localDay();
  if (dailyRewardDue(main.checkinsToday, state.link?.dailyDate, today)) {
    rewards.push(snapshot.catalog.mainToCz.dailyReward);
  }
  const urUnlocked = main.cardIds.filter((id) => UR_CARD_BY_ID.has(id));
  for (const id of urUnlocked) {
    useGame.getState().unlockURCard(id);
  }
  if (rewards.length === 0 && newClaims.length === 0 && state.link?.lastSyncAt) return;
  if (rewards.length === 0) {
    useGame.getState().transact((cur) => ({
      link: {
        ...(cur.link ?? {}),
        mainPlayerId: main.playerId,
        mainName: main.displayName,
        lastSyncAt: Date.now(),
        claimed: [...(cur.link?.claimed ?? []), ...newClaims],
      },
    }));
    return;
  }
  const dust = rewards.filter((r) => r.kind === 'dust').reduce((sum, r) => sum + r.qty, 0);
  const clover = rewards.filter((r) => r.kind === 'clover').reduce((sum, r) => sum + r.qty, 0);
  const meals = rewards.filter((r) => r.kind === 'meal');
  useGame.getState().transact((cur) => {
    const next = { ...cur };
    if (dust) next.dust = cur.dust + dust;
    if (clover) next.items = { ...cur.items, clover: (cur.items.clover ?? 0) + clover };
    if (meals.length) {
      next.meals = { ...cur.meals };
      for (const meal of meals) {
        if (!meal.id) continue;
        const id = meal.id as keyof typeof next.meals;
        next.meals[id] = (next.meals[id] ?? 0) + meal.qty;
      }
    }
    next.link = {
      ...(cur.link ?? {}),
      mainPlayerId: main.playerId,
      mainName: main.displayName,
      lastSyncAt: Date.now(),
      claimed: [...(cur.link?.claimed ?? []), ...newClaims],
      ...(main.checkinsToday ? { dailyDate: today } : {}),
    };
    return next;
  });
  const parts = [
    dust ? `坊巷尘 +${dust}` : '',
    clover ? `四叶草 +${clover}` : '',
    ...meals.map((m) => `便当 ×${m.qty}`),
  ].filter(Boolean);
  featureNotify(`主程序联动：${parts.join('，')}`);
}

/** session 一次返回的快照直接落地，避免进入时再打一次 /link/snapshot。 */
export function applyLinkSnapshot(snapshot: LinkSnapshot): void {
  useLink.getState().set({ status: 'ready', snapshot, error: null, lastSyncAt: Date.now() });
  applyMainRewards(snapshot);
}

export async function syncMain(): Promise<LinkSnapshot | null> {
  if (useOnline.getState().status !== 'online') return null;
  const boundMain = useOnline.getState().link?.mainPlayerId;
  if (!boundMain) {
    useLink.getState().set({ status: 'idle', snapshot: null, error: null });
    return null;
  }
  useLink.getState().set({ status: 'loading', error: null });
  try {
    const snapshot = await api<LinkSnapshot>('/api/link/snapshot');
    if (!snapshot.link || snapshot.link.mainPlayerId !== boundMain || snapshot.main.playerId !== boundMain) {
      useLink.getState().set({ status: 'error', error: '当前主程序账号与小店不一致', snapshot: null });
      return null;
    }
    useLink.getState().set({ status: 'ready', snapshot, error: null, lastSyncAt: Date.now() });
    applyMainRewards(snapshot);
    return snapshot;
  } catch (err) {
    useLink.getState().set({
      status: 'error',
      error: err instanceof Error ? err.message : '主程序暂时没有连线',
    });
    return null;
  }
}

export async function initLink(): Promise<void> {
  await syncMain();
  // 刚发放的主程序奖励要先落服务端，主程序随后拉取才能看到同一份数字。
  await flushNow();
}

// 网络失败时保留 requestId：重试复用同一个幂等键，避免主程序重复扣尘。
const pendingMainRequests = new Map<string, string>();
const pendingCzRequests = new Map<string, string>();

export async function exchangeMainToCz(packageId: string): Promise<boolean> {
  const snapshot = useLink.getState().snapshot;
  const pkg = snapshot?.catalog.mainToCz.packages.find((p) => p.id === packageId);
  if (!snapshot || !pkg) return false;
  let requestId = pendingMainRequests.get(packageId);
  if (!requestId) {
    requestId = newRequestId();
    pendingMainRequests.set(packageId, requestId);
  }
  useLink.getState().set({ pendingPackage: packageId });
  try {
    // 先把最新存档落到服务端，服务端事务才能在不丢进度的基础上发奖。
    if (!(await ensureSynced())) {
      featureNotify('存档还没同步上，稍后再试');
      return false;
    }
    const data = await api<{ reward: LinkReward; already?: boolean; save?: SaveData | null }>('/api/link/main-to-cz', {
      method: 'POST',
      body: JSON.stringify({ packageId, requestId }),
    });
    // 服务端已扣主程序尘并写入奖励，客户端只采用返回的存档。
    if (data.save) hydrateServerSave(data.save);
    pendingMainRequests.delete(packageId);
    featureNotify(`已从主程序带回：${pkg.name}`);
    await syncMain();
    return true;
  } catch (err) {
    featureNotify(err instanceof Error ? err.message : '兑换失败');
    return false;
  } finally {
    useLink.getState().set({ pendingPackage: null });
  }
}

export async function exchangeCzToMain(packageId: string): Promise<boolean> {
  const snapshot = useLink.getState().snapshot;
  const pkg = snapshot?.catalog.czToMain.packages.find((p) => p.id === packageId);
  if (!snapshot || !pkg) return false;
  const state = useGame.getState();
  if (state.dust < (pkg.costCzDust ?? 0) || (state.items.clover ?? 0) < (pkg.costClover ?? 0)) {
    featureNotify('菜总这边的物资不够');
    return false;
  }
  let requestId = pendingCzRequests.get(packageId);
  if (!requestId) {
    requestId = newRequestId();
    pendingCzRequests.set(packageId, requestId);
  }
  useLink.getState().set({ pendingPackage: packageId });
  try {
    if (!(await ensureSynced())) {
      featureNotify('存档还没同步上，稍后再试');
      return false;
    }
    const data = await api<{ reward: LinkReward; already?: boolean; save?: SaveData | null }>('/api/link/cz-to-main', {
      method: 'POST',
      body: JSON.stringify({ packageId, requestId }),
    });
    // 服务端已扣菜总物资并发放主程序奖励，客户端只采用返回的存档。
    if (data.save) hydrateServerSave(data.save);
    pendingCzRequests.delete(packageId);
    featureNotify(`已送到主程序：${pkg.name}`);
    await syncMain();
    return true;
  } catch (err) {
    featureNotify(err instanceof Error ? err.message : '兑换失败');
    return false;
  } finally {
    useLink.getState().set({ pendingPackage: null });
  }
}
