// 启动门禁的纯推导：隐私 → 登录 → 剧情 → 逐步开启 → 完全自由。
// 全部输入都来自服务端权威状态（登录态、剧情进度、解锁推导）+ 本机隐私同意标记，
// 这样首次启动与再次打开走同一套判断，已完成的步骤不会重复执行。
import type { StoryAct, StoryFile, StoryProgress, StoryUnlockKey } from '@/types';
import { actById, actRequiredDone, completedSet, deriveUnlocks } from '@/data/story';

export const ALL_UNLOCKS: StoryUnlockKey[] = ['open', 'collection', 'shop', 'exchange', 'battle', 'growth'];

export type OnboardingStep = 'privacy' | 'login' | 'pending' | 'story' | 'unlock' | 'free';

export interface OnboardingInput {
  /** 本机是否已同意当前版本的隐私政策。 */
  privacy: boolean;
  /** 是否已登录账号（匿名会话不算）。 */
  loggedIn: boolean;
  /** 剧本是否已加载（含失败后放弃等待）。 */
  storyLoaded: boolean;
  file: StoryFile | null;
  progress: StoryProgress | null;
}

export interface OnboardingState {
  step: OnboardingStep;
  storyDone: boolean;
  unlocksDone: boolean;
}

/** 剧情是否已完成：跳过全算完成；否则五幕必做步骤全部完成。 */
function isStoryDone(file: StoryFile | null, progress: StoryProgress | null): boolean {
  if (!progress) return false;
  if (progress.skipped) return true;
  if (!file) return false;
  const done = completedSet(progress);
  return file.acts.every((act) => actRequiredDone(act, done));
}

function derivedUnlocks(file: StoryFile | null, progress: StoryProgress | null): StoryUnlockKey[] {
  if (file) return deriveUnlocks(file, progress);
  return progress?.unlocks ?? [];
}

export function onboardingState(input: OnboardingInput): OnboardingState {
  const storyDone = isStoryDone(input.file, input.progress);
  const unlocks = derivedUnlocks(input.file, input.progress);
  const unlocksDone = ALL_UNLOCKS.every((key) => unlocks.includes(key));

  let step: OnboardingStep;
  if (!input.privacy) step = 'privacy';
  else if (!input.loggedIn) step = 'login';
  else if (!input.storyLoaded) step = 'pending';
  // 剧本加载失败（loaded=true 但 file=null）时放行：内容不可用不能把人锁死。
  else if (!input.file) step = 'free';
  else if (!storyDone) step = 'story';
  else if (!unlocksDone) step = 'unlock';
  else step = 'free';

  return { step, storyDone, unlocksDone };
}

/** 最早一幕必做未完成的幕；全部完成返回 undefined。 */
export function firstIncompleteAct(file: StoryFile, progress: StoryProgress | null): StoryAct | undefined {
  const done = completedSet(progress);
  return file.acts.find((act) => !actRequiredDone(act, done));
}

/**
 * 剧情继续点：第一个必做未完成的幕；附 resume=1 让剧情页从上次阅读句继续，
 * 避免每次打开都从本幕第一句重播。
 */
export function storyLanding(file: StoryFile, progress: StoryProgress | null): string {
  const act = firstIncompleteAct(file, progress) ?? actById(file, progress?.actId ?? '') ?? file.acts[0];
  if (!act) return '/play/story';
  const resume = !!progress && progress.actId === act.id && progress.beat > 0;
  return `/play/story?act=${act.id}${resume ? '&resume=1' : ''}`;
}

/** 逐步开启：去能解锁第一个缺失功能的幕（正常情况下剧情完成即已全解锁）。 */
export function unlockLanding(file: StoryFile, progress: StoryProgress | null): string {
  const unlocks = new Set(derivedUnlocks(file, progress));
  const missing = new Set(ALL_UNLOCKS.filter((key) => !unlocks.has(key)));
  if (missing.size > 0) {
    const act = file.acts.find((candidate) => candidate.unlocks.some((key) => missing.has(key)));
    if (act) return `/play/story?act=${act.id}`;
  }
  return storyLanding(file, progress);
}

/** 当前步骤应该落在哪个页面。 */
export function onboardingLanding(
  step: OnboardingStep,
  file: StoryFile | null,
  progress: StoryProgress | null,
): string {
  switch (step) {
    case 'privacy':
      return '/play/privacy';
    case 'login':
      return '/play/login';
    case 'story':
      return file ? storyLanding(file, progress) : '/play/story';
    case 'unlock':
      return file ? unlockLanding(file, progress) : '/play/story';
    case 'free':
      return '/play/map';
    default:
      return '/play/map';
  }
}

/** 应用入口路由：打开这些地址视为「启动应用」，需要按顺序执行门禁。 */
export function isEntryPath(pathname: string): boolean {
  return pathname === '/' || pathname === '/play' || pathname === '/play/map';
}

/** 入口地址还要不带深链参数：/play/map?poi=xxx 是从外部打开某个点位，不打断。 */
export function isEntryUrl(raw: string): boolean {
  try {
    const url = new URL(raw, 'http://local');
    return isEntryPath(url.pathname) && url.search === '';
  } catch {
    return false;
  }
}

/** 未登录时仍可访问的页面：登录入口、隐私政策、账号设置与对外分享页。 */
export function isLoginExempt(pathname: string): boolean {
  return (
    pathname === '/play/login' ||
    pathname === '/play/privacy' ||
    pathname.startsWith('/play/settings') ||
    pathname.startsWith('/play/share/')
  );
}

/** 只接受站内 /play/ 路径，避免开放重定向；空值或非法值回落到给定默认页。 */
export function safeReturnPath(raw: string | null | undefined, fallback = '/play/map'): string {
  if (!raw) return fallback;
  try {
    const url = new URL(raw, window.location.origin);
    // 登录/隐私页自身不能作为返回目标，否则会原地打转。
    if (url.pathname === '/play/login' || url.pathname === '/play/privacy') return fallback;
    if (url.origin === window.location.origin && url.pathname.startsWith('/play/')) {
      return url.pathname + url.search + url.hash;
    }
  } catch {
    /* fall through */
  }
  return fallback;
}

/** 登录页地址；return 参数带回原目标，登录完成后由门禁决定是继续剧情还是回到原页。 */
export function loginRedirect(pathname: string, search: string): string {
  const target = `${pathname}${search}`;
  if (!target || target === '/play/login' || target.startsWith('/play/login?')) return '/play/login';
  return `/play/login?return=${encodeURIComponent(target)}`;
}