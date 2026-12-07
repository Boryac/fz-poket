import type { ApiError, Bootstrap, GrowthConfig, GrowthStatus, GrowthSyncResult } from '@/types';

export const API_BASE = '/api/v1';

const CSRF_STORAGE_KEY = 'fz-csrf-token';

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;
  readonly next?: string;

  constructor(payload: ApiError, status: number) {
    super(payload.message);
    this.name = 'ApiRequestError';
    this.code = payload.code;
    this.status = status;
    this.next = payload.next;
  }
}

function isApiErrorShape(value: unknown): value is ApiError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ApiError).code === 'string' &&
    typeof (value as ApiError).message === 'string'
  );
}

function readCsrfToken(): string | null {
  try {
    return window.localStorage.getItem(CSRF_STORAGE_KEY);
  } catch {
    return null;
  }
}

function rememberCsrfToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(CSRF_STORAGE_KEY, token);
    else window.localStorage.removeItem(CSRF_STORAGE_KEY);
  } catch {
    // localStorage may be unavailable (private mode / disabled); CSRF then rides on cookies only.
  }
}

function extractCsrfToken(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const direct = record.csrfToken ?? record.csrf_token;
  if (typeof direct === 'string' && direct.length > 0) return direct;
  const bootstrap = record.bootstrap;
  if (bootstrap && typeof bootstrap === 'object' && isBootstrapLike(bootstrap)) {
    const nested = (bootstrap as Record<string, unknown>).csrfToken;
    if (typeof nested === 'string' && nested.length > 0) return nested;
  }
  return null;
}

function isBootstrapLike(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'playerId' in value && 'mode' in value;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Skip the implicit bootstrap fetch (used while loading bootstrap itself). */
  skipBootstrap?: boolean;
  /** Internal: marks a retried write so the retry happens at most once. */
  _retried?: boolean;
}

async function bootstrapOnce(): Promise<void> {
  const res = await fetch(`${API_BASE}/bootstrap`, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return;
  const value: unknown = await res.json().catch(() => null);
  rememberCsrfToken(extractCsrfToken(value));
}

let bootstrapPromise: Promise<void> | null = null;

async function ensureCsrf(): Promise<void> {
  if (readCsrfToken()) return;
  if (!bootstrapPromise) {
    bootstrapPromise = bootstrapOnce().finally(() => {
      bootstrapPromise = null;
    });
  }
  await bootstrapPromise;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const write = method !== 'GET';

  if (write) await ensureCsrf();

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const csrf = readCsrfToken();
  if (csrf) headers['X-CSRF-Token'] = csrf;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'include',
    headers,
    signal: options.signal,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const value: unknown = await res.json().catch(() => null);

  // 自愈：写请求在「没带头」或「带了头但服务端 403（token 与会话不匹配）」时，
  // 从响应体取服务端下发的当前会话 token（csrf.go 已在 403 附 token），
  // 存下后重发一次。最多重试一次，防死循环。会话已过期（401）时不重试——
  // 那种情况由上层重新 bootstrap。
  if (write && !options._retried && (!csrf || res.status === 403)) {
    rememberCsrfToken(extractCsrfToken(value));
    if (readCsrfToken()) {
      return request<T>(path, { ...options, skipBootstrap: true, _retried: true });
    }
    // 响应体没带 token：强制重新 bootstrap（会用当前 cookie 会话的响应覆盖 localStorage）。
    await ensureCsrf();
    if (readCsrfToken()) {
      return request<T>(path, { ...options, skipBootstrap: true, _retried: true });
    }
    throw new ApiRequestError({ code: 'csrf_missing', message: '会话校验失败，请刷新页面重试。' }, res.status);
  }

  if (!res.ok) {
    const payload: ApiError = isApiErrorShape(value)
      ? value
      : { code: `http_${res.status}`, message: `请求失败（${res.status}）` };
    throw new ApiRequestError(payload, res.status);
  }

  return value as T;
}

export const api = {
  getBootstrap: () => request<Bootstrap>('/bootstrap', { skipBootstrap: true }),
  createSession: () => request<unknown>('/session', { method: 'POST' }),
  recoverSession: (secret: string) => request<unknown>('/session/recover', { method: 'POST', body: { secret } }),
  register: (username: string, password: string) =>
    request<unknown>('/auth/register', { method: 'POST', body: { username, password } }),
  login: (username: string, password: string) =>
    request<unknown>('/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request<unknown>('/auth/logout', { method: 'POST' }),
  getAccount: () => request<unknown>('/account'),
  updateProfile: (displayName: string, avatar: string) =>
    request<unknown>('/account/profile', { method: 'PATCH', body: { displayName, avatar } }),
  getConfig: () => request<unknown>('/config'),
  getDust: () => request<unknown>('/dust'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<unknown>('/auth/password', { method: 'POST', body: { currentPassword, newPassword } }),
  getPois: () => request<unknown>('/pois'),
  createCheckin: (poiId: string, samples?: unknown[]) =>
    request<unknown>('/checkins', { method: 'POST', body: { poiId, samples } }),
  completeCheckin: (id: string, samples?: unknown[]) =>
    request<unknown>(`/checkins/${encodeURIComponent(id)}/complete`, { method: 'POST', body: { samples: samples ?? [] } }),
  openPack: (id: string) => request<unknown>(`/packs/${encodeURIComponent(id)}/open`, { method: 'POST' }),
  settlePack: (id: string, body: unknown) =>
    request<unknown>(`/packs/${encodeURIComponent(id)}/settle`, { method: 'POST', body }),
  dustCard: (cardId: string) =>
    request<unknown>(`/cards/${encodeURIComponent(cardId)}/dust`, { method: 'POST' }),
  decomposeCard: (cardDefId: string, count = 1, currency: 'dust' | 'fragment' = 'dust') =>
    request<unknown>(`/collection/${encodeURIComponent(cardDefId)}/decompose`, { method: 'POST', body: { count, currency } }),
  exchangePack: (packType: string, poiId: string) =>
    request<unknown>('/exchange', { method: 'POST', body: { pack_type: packType, poi_id: poiId } }),
  getShop: () => request<unknown>('/shop'),
  purchaseShopItem: (itemId: string) =>
    request<unknown>('/shop/purchase', { method: 'POST', body: { itemId } }),
  getCollection: () => request<unknown>('/collection'),
  getOdds: () => request<unknown>('/odds'),
  getRecords: () => request<unknown>('/records'),
  getLeaderboard: () => request<unknown>('/leaderboard'),
  getDivinationStatus: () => request<unknown>('/divination/status'),
  throwDivination: (triggerMode: 'shake' | 'flip' | 'button') =>
    request<unknown>('/divination/throw', { method: 'POST', body: { trigger_mode: triggerMode } }),
  getGrowthConfig: () => request<GrowthConfig>('/growth/config'),
  getGrowthStatus: () => request<GrowthStatus>('/growth/status'),
  syncGrowth: () => request<GrowthSyncResult>('/growth/sync', { method: 'POST', body: {} }),
  getBattleConfig: () => request<unknown>('/battle/config'),
  joinBattleQueue: (body: unknown) => request<unknown>('/battle/queue', { method: 'POST', body }),
  cancelBattleQueue: () => request<unknown>('/battle/queue', { method: 'DELETE' }),
  submitBattleAnswer: (body: unknown) => request<unknown>('/battle/answer', { method: 'POST', body }),
  forfeitBattle: (body: unknown) => request<unknown>('/battle/forfeit', { method: 'POST', body }),
  // 故事模式 + 新手模式
  getStory: () => request<unknown>('/story'),
  putStoryProgress: (actId: string, beat: number) =>
    request<unknown>('/story/progress', { method: 'PUT', body: { actId, beat } }),
  completeStoryStep: (stepId: string) =>
    request<unknown>(`/story/steps/${encodeURIComponent(stepId)}/complete`, { method: 'POST' }),
  skipStory: () => request<unknown>('/story/skip', { method: 'POST' }),
};

export function clearCsrfToken(): void {
  rememberCsrfToken(null);
}

/** Store a CSRF token returned by login/register responses. */
export function rememberCsrfFromResponse(value: unknown): void {
  rememberCsrfToken(extractCsrfToken(value));
}
