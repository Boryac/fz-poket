// v0.4 特性钩子：store 在关键事件处调用，特性模块只注册自己的钩子，不改 store。
// 所有钩子拿到的 api 与 store 动作同构：get() 读状态，transact() 打补丁，notify() 弹提示。
import type { FeedId, LootEntry, SaveData, Trip, Visitor } from './types';

export interface FeatureApi {
  get(): SaveData;
  /**
   * 打补丁。返回对象直接合并；返回函数则拿最新状态再算（钩子链里推荐，避免相互覆盖）；
   * 返回 void 表示不改。打完补丁自动结算成就。
   */
  transact(fn: (s: SaveData) => Partial<SaveData> | ((s: SaveData) => Partial<SaveData> | void) | void): void;
  notify(msg: string): void;
}

export type HookEvent =
  | 'boot'
  | 'tick'
  | 'depart'
  | 'settled'
  | 'visitorSpawn'
  | 'visitorGreet'
  | 'visitorFeed'
  | 'visitorLeave';

export interface HookPayloads {
  boot: { now: number };
  tick: { now: number };
  depart: { trip: Trip };
  settled: { trip: Trip; loot: LootEntry[] };
  visitorSpawn: { visitor: Visitor };
  visitorGreet: { visitor: Visitor; dust: number; fragments: number };
  visitorFeed: { visitor: Visitor; feedId: FeedId; favorite: boolean; dust: number; fragments: number; clover: boolean };
  visitorLeave: { visitor: Visitor; reason: 'timeout' | 'dismiss' | 'displeased' };
}

type AnyHook = (api: FeatureApi, payload: never) => void;

const hooks = new Map<HookEvent, { name: string; fn: AnyHook }[]>();

export function registerHook<E extends HookEvent>(event: E, name: string, fn: (api: FeatureApi, payload: HookPayloads[E]) => void): void {
  const list = hooks.get(event) ?? [];
  if (list.some((h) => h.name === name)) return;
  list.push({ name, fn: fn as AnyHook });
  hooks.set(event, list);
}

export function runHooks<E extends HookEvent>(event: E, api: FeatureApi, payload: HookPayloads[E]): void {
  for (const { fn } of hooks.get(event) ?? []) {
    try {
      (fn as (api: FeatureApi, payload: HookPayloads[E]) => void)(api, payload);
    } catch (err) {
      // 单个特性钩子出错不能拖垮游戏主流程
      console.error(`[feature:${event}]`, err);
    }
  }
}

/** 仅测试用。 */
export function resetHooksForTest(): void {
  hooks.clear();
}

let notifier: ((msg: string) => void) | null = null;
export function setFeatureNotifier(fn: (msg: string) => void): void {
  notifier = fn;
}
export function featureNotify(msg: string): void {
  notifier?.(msg);
}