// 故事模式纯逻辑：不依赖 React，供 useStoryStore、StoryPage、StoryCoach 与单测共用。
// 内容来自服务端 /api/v1/story（与 shared/story.json 同源），这里只做推导与路由映射。
import type { StoryAct, StoryFile, StoryProgress, StoryStep, StoryUnlockKey } from '@/types';

/** 剧情里的约定路由 → 应用真实路由。 */
export function storyRoute(route?: string): string {
  switch (route) {
    case '/pack/open':
      return '/play/packs';
    case '/collection':
    case '/collection/decompose':
      return '/play/collection';
    case '/checkin':
    case '/home':
      return '/play/map';
    case '/story':
      return '/play/story';
    case '/battle':
      return '/play/battle';
    case '/growth':
      return '/play/growth';
    case '/exchange':
      return '/play/exchange';
    default:
      return '/play/map';
  }
}

export function actById(file: StoryFile, actId: string): StoryAct | undefined {
  return file.acts.find((act) => act.id === actId);
}

export function stepById(file: StoryFile, stepId: string): StoryStep | undefined {
  for (const act of file.acts) {
    const found = act.steps.find((step) => step.id === stepId);
    if (found) return found;
  }
  return undefined;
}

export function completedSet(progress: StoryProgress | null | undefined): Set<string> {
  return new Set(progress?.steps ?? []);
}

/** 当前幕的必做步骤（保持剧本顺序），去掉已完成的。 */
export function requiredSteps(act: StoryAct, done: Set<string>): StoryStep[] {
  return act.steps.filter((step) => !step.optional && !done.has(step.id));
}

/** 当前幕的可选步骤（如第三幕的真到访支线）。 */
export function optionalSteps(act: StoryAct, done: Set<string>): StoryStep[] {
  return act.steps.filter((step) => step.optional && !done.has(step.id));
}

/** 幕的必做进度是否已全部完成。 */
export function actRequiredDone(act: StoryAct, done: Set<string>): boolean {
  return act.steps.every((step) => step.optional || done.has(step.id));
}

/** 下一幕（当前幕必做完成后才有）。 */
export function nextAct(file: StoryFile, actId: string): StoryAct | undefined {
  const index = file.acts.findIndex((act) => act.id === actId);
  if (index < 0 || index + 1 >= file.acts.length) return undefined;
  return file.acts[index + 1];
}

/**
 * 当前任务：当前幕第一个未完成的必做步骤。
 * 没有待办必做步骤时返回 null（由 coach 转成「继续剧情」）。
 */
export function currentTask(
  file: StoryFile,
  progress: StoryProgress | null | undefined,
): { act: StoryAct; step: StoryStep } | null {
  if (!progress || progress.skipped) return null;
  const act = actById(file, progress.actId);
  if (!act) return null;
  const open = requiredSteps(act, completedSet(progress))[0];
  if (!open) return null;
  return { act, step: open };
}

/** 与服务端一致的解锁推导：跳过全开；从未进入按第一幕；否则累计到当前幕。 */
export function deriveUnlocks(file: StoryFile, progress: StoryProgress | null | undefined): StoryUnlockKey[] {
  const seen = new Set<StoryUnlockKey>();
  const out: StoryUnlockKey[] = [];
  const add = (keys: StoryUnlockKey[]) => {
    for (const key of keys) {
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
  };
  if (!progress) {
    if (file.acts[0]) add(file.acts[0].unlocks);
    return out;
  }
  if (progress.skipped) {
    for (const act of file.acts) add(act.unlocks);
    return out;
  }
  if (!progress.actId) {
    if (file.acts[0]) add(file.acts[0].unlocks);
    return out;
  }
  for (const act of file.acts) {
    add(act.unlocks);
    if (act.id === progress.actId) break;
  }
  return out;
}

/** 下一句索引；走到句尾返回 -1（表示本幕对白结束）。 */
export function nextBeatIndex(act: StoryAct, beat: number): number {
  return beat + 1 >= act.beats.length ? -1 : beat + 1;
}

/** 跳过本幕：交给本幕首个未完成必做步骤（没有则本幕结束）。 */
export function firstOpenStep(act: StoryAct, done: Set<string>): StoryStep | undefined {
  return act.steps.find((step) => !step.optional && !done.has(step.id));
}

/**
 * 解锁集合：服务端按 maxActId 累计的 unlocks 优先（支持「剧情未过但已解锁」的内部号），
 * 本地按 actId 推导仅作兜底。
 */
export function resolveUnlocks(
  file: StoryFile | null,
  progress: StoryProgress | null | undefined,
): StoryUnlockKey[] {
  if (progress?.unlocks && progress.unlocks.length > 0) return progress.unlocks;
  return file ? deriveUnlocks(file, progress) : [];
}

/** 剧情背景素材目录（素材随 web/public 静态分发）。 */
const STORY_BG_BASE = '/assets/story/bg';

/** 当前幕的场景背景完整 URL；竖屏按同名 -portrait 约定取竖版。 */
export function actBackground(act: StoryAct, portrait: boolean): string {
  const bg = act.scene.bg;
  const file = portrait && bg.endsWith('-landscape.webp') ? bg.replace('-landscape.webp', '-portrait.webp') : bg;
  return `${STORY_BG_BASE}/${file}`;
}

/**
 * 任务所在页面 → 要加外发光的元素锚点。
 * 剧本里的 anchor 是场景点位 id，发光要落在真实页面元素上，故按路由映射。
 */
export function glowAnchorFor(route: string): string | undefined {
  switch (route) {
    case '/play/packs':
      return 'open.pack';
    case '/play/collection':
      return 'collection.card';
    case '/play/map':
      return 'map.sheet';
    case '/play/battle':
      return 'battle.stake';
    case '/play/growth':
      return 'growth.entry';
    case '/play/exchange':
      return 'exchange.tab';
    default:
      return undefined;
  }
}

/** 一次发放的多条奖励 → 一句界面文案（同类合并，避免「剧情卡包已放入开包页」重复三遍）。 */
export function describeGranted(items: string[]): string {
  let packs = 0;
  let dust = 0;
  let fragments = 0;
  let cards = 0;
  for (const item of items) {
    if (item.startsWith('pack:')) packs += 1;
    else if (item.startsWith('dust:')) dust += Number(item.slice(5)) || 0;
    else if (item.startsWith('fragments:')) fragments += Number(item.slice(10)) || 0;
    else if (item.startsWith('cards:')) cards += Number(item.slice(6)) || 0;
  }
  const parts: string[] = [];
  if (packs > 0) parts.push(packs > 1 ? `${packs} 个剧情卡包已放入开包页` : '剧情卡包已放入开包页');
  if (dust > 0) parts.push(`获得 ${dust} 点尘`);
  if (fragments > 0) parts.push(`获得 ${fragments} 个碎片`);
  if (cards > 0) parts.push(`获得 ${cards} 张卡牌`);
  return parts.join(' · ') || '剧情奖励已到账';
}
