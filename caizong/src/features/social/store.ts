// 社交模块独立 store：好友码 / 好友列表 / 脚印 / 明信片收件箱 / 全服墙。
// 社交数据不进 SaveData，全部走服务端表（server/index.ts）。
import { create } from 'zustand';
import { apiUrl } from '../../game/apiBase';
import { setServerWallet } from '../../game/online';
import { useGame } from '../../game/store';
import { POSTCARD_BY_ID } from '../../game/data';

export interface FriendRow {
  id: string;
  name: string;
  shopLevel: number;
  postcards: number;
  wall: (string | null)[];
  mood: number;
  lastSeenAt: number;
}

export interface VisitRow {
  id: number;
  message: string;
  createdAt: number;
  guestName: string;
  /** 已读时间戳；null = 未读（客户端维护，服务端不存） */
  readAt?: number | null;
}

export interface MailRow {
  id: number;
  fromId: string;
  postcardId: string;
  text: string;
  createdAt: number;
  claimedAt: number | null;
}

export interface WallPost {
  id: number;
  playerId: string;
  playerName: string;
  postcardId: string;
  text: string;
  createdAt: number;
  likes: number;
  comments: number;
  likedByMe: boolean;
}

export interface WallComment {
  id: number;
  playerName: string;
  text: string;
  createdAt: number;
}

interface SocialState {
  loading: boolean;
  error: string | null;
  code: string;
  friends: FriendRow[];
  visits: VisitRow[];
  unreadVisits: number;
  mail: MailRow[];
  unreadMail: number;
  wall: WallPost[];
  set: (patch: Partial<SocialState>) => void;
}

export const useSocial = create<SocialState>()((set) => ({
  loading: false,
  error: null,
  code: '',
  friends: [],
  visits: [],
  unreadVisits: 0,
  mail: [],
  unreadMail: 0,
  wall: [],
  set: (patch) => set(patch),
}));

/** 便捷 set：同步更新社交状态。 */
function set(patch: Partial<SocialState>): void {
  useSocial.setState(patch);
}

/** fetch 封装：同源 cookie，失败抛 Error(服务端 {error})。 */
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

/** 文本统一 trim + 截断（与服务端 clean() 对齐，客户端预截断减少无效请求）。 */
export function cleanText(value: string, max: number): string {
  return value.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
}

export function isFriendCodeFormat(code: string): boolean {
  return /^[A-HJ-NP-Z2-9]{8}$/.test(code);
}

/** 好友码是独立 8 位码，只用于加好友，与主程序账号/存档无关。 */

export async function fetchFriends(): Promise<void> {
  try {
    const data = await api<{ code: string; friends: FriendRow[] }>('/api/friends');
    set({
      code: data.code,
      friends: data.friends,
      error: null,
    });
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '好友列表加载失败' });
  }
}

export async function addFriend(code: string): Promise<boolean> {
  try {
    await api('/api/friends', { method: 'POST', body: JSON.stringify({ code }) });
    await fetchFriends();
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '加好友失败' });
    return false;
  }
}

export async function removeFriend(id: string): Promise<boolean> {
  try {
    await api('/api/friends', { method: 'DELETE', body: JSON.stringify({ id }) });
    useSocial.setState((s) => ({ friends: s.friends.filter((f) => f.id !== id) }));
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '删除好友失败' });
    return false;
  }
}

export async function fetchVisits(): Promise<void> {
  try {
    const data = await api<{ rows: VisitRow[] }>('/api/visits?host=me');
    set({ visits: data.rows, unreadVisits: data.rows.filter((r) => !r.readAt).length });
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '脚印加载失败' });
  }
}

export async function postVisit(hostId: string, message: string): Promise<boolean> {
  try {
    await api('/api/visits', { method: 'POST', body: JSON.stringify({ hostId, message }) });
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '留言失败' });
    return false;
  }
}

export async function fetchMail(): Promise<void> {
  try {
    const data = await api<{ rows: MailRow[] }>('/api/postcard-mail');
    set({ mail: data.rows, unreadMail: data.rows.filter((r) => r.claimedAt == null).length });
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '收件箱加载失败' });
  }
}

export async function sendMail(toId: string, postcardId: string, text: string): Promise<boolean> {
  try {
    await api('/api/postcard-mail', {
      method: 'POST',
      body: JSON.stringify({ toId, postcardId, text }),
    });
    await fetchMail();
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '寄明信片失败' });
    return false;
  }
}

export interface ClaimMailResp {
  ok: boolean;
  postcardId: string;
  already: boolean;
  granted: 'postcard' | 'fragments' | '';
  postcards?: string[];
  fragments?: number;
}

/**
 * 领取明信片：奖励由服务端在单事务内幂等发放（已拥有转 10 碎片并入账本，
 * 未拥有收入明信片列表），前端只应用服务端返回的权威结果；
 * 断网或服务端失败时不落任何本地奖励，只提示错误。
 */
export async function claimMail(mailId: number, notify: (m: string) => void): Promise<void> {
  try {
    const data = await api<ClaimMailResp>(`/api/postcard-mail/${mailId}/claim`, { method: 'POST' });
    const s = useGame.getState();
    const title = POSTCARD_BY_ID.get(data.postcardId)?.title ?? data.postcardId;
    if (data.granted === 'postcard' && Array.isArray(data.postcards)) {
      useGame.setState({
        postcards: data.postcards,
        stats: { ...s.stats, postcards: data.postcards.length },
      });
      notify(`收下《${title}》`);
    } else if (data.granted === 'fragments' && typeof data.fragments === 'number') {
      setServerWallet(undefined, data.fragments);
      useGame.setState({ fragments: data.fragments });
      notify(`《${title}》已有，拆成 10 碎片`);
    } else if (data.already) {
      notify('这封明信片已经领取过了');
    }
    // 明信片数量变化可能触发成就，和旧本地 transact 行为保持一致。
    useGame.getState().checkAchievements();
    await fetchMail();
  } catch (err) {
    // 断网或服务端失败：不落本地奖励，只提示。
    notify(err instanceof Error ? err.message : '领取失败');
  }
}

export async function fetchWall(): Promise<void> {
  try {
    const data = await api<{ rows: WallPost[] }>('/api/wall');
    set({ wall: data.rows, error: null });
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '全服墙加载失败' });
  }
}

export async function postWall(postcardId: string, text: string): Promise<boolean> {
  try {
    await api('/api/wall', { method: 'POST', body: JSON.stringify({ postcardId, text }) });
    await fetchWall();
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '发布失败' });
    return false;
  }
}

export async function toggleLike(postId: number, liked: boolean): Promise<boolean> {
  try {
    await api(`/api/wall/${postId}/like`, { method: liked ? 'DELETE' : 'POST' });
    await fetchWall();
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '点赞失败' });
    return false;
  }
}

export async function fetchComments(postId: number): Promise<WallComment[]> {
  try {
    const data = await api<{ rows: WallComment[] }>(`/api/wall/${postId}/comments`);
    return data.rows;
  } catch {
    return [];
  }
}

export async function postComment(postId: number, text: string): Promise<boolean> {
  try {
    await api(`/api/wall/${postId}/comments`, { method: 'POST', body: JSON.stringify({ text }) });
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '评论失败' });
    return false;
  }
}

export async function reportPost(postId: number): Promise<boolean> {
  try {
    await api(`/api/wall/${postId}/report`, { method: 'POST' });
    return true;
  } catch (err) {
    set({ error: err instanceof Error ? err.message : '举报失败' });
    return false;
  }
}
