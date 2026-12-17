// 启动门禁：严格按「隐私 → 登录 → 剧情 → 逐步开启 → 完全自由」推进。
// 判断依据全部是权威状态（服务端登录态/剧情进度 + 本机隐私同意），所以刷新、
// 再次打开、换页面都不会重复执行已完成的步骤；剧情未完成时只在「启动应用」
// 的入口地址把玩家送回剧情流程，深链到任务页视为继续流程，不打断操作。
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGameStore } from '@/store/useGameStore';
import { useStoryStore } from '@/store/useStoryStore';
import { usePrivacyAccepted } from '@/game/privacy';
import {
  isEntryUrl,
  isLoginExempt,
  loginRedirect,
  onboardingLanding,
  onboardingState,
  safeReturnPath,
} from '@/data/onboarding';

// 模块加载时的地址即本次文档的入口；之后的 SPA 跳转不会改它。
const ENTRY_URL =
  typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search;

export function useOnboardingGate(): boolean {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const ready = useGameStore((s) => s.ready);
  const mode = useGameStore((s) => s.mode);
  const error = useGameStore((s) => s.error);
  const account = useGameStore((s) => s.account);
  const file = useStoryStore((s) => s.file);
  const storyLoaded = useStoryStore((s) => s.loaded);
  const progress = useStoryStore((s) => s.progress);
  const privacy = usePrivacyAccepted();

  const state = onboardingState({
    privacy,
    loggedIn: !!account?.authenticated,
    storyLoaded,
    file,
    progress,
  });

  /** 入口剧情只在每次文档加载时引导一次，中途切页不反复拉回。 */
  const entered = useRef(false);
  const prevStep = useRef<string | null>(null);

  useEffect(() => {
    // 演示模式整体旁路；初始化失败时不门禁，避免把错误页来回重定向。
    if (mode === 'demo' || !ready || error) return;
    const step = state.step;

    if (step === 'privacy') {
      if (pathname !== '/play/privacy' && !pathname.startsWith('/play/share/')) {
        navigate('/play/privacy', { replace: true });
      }
      prevStep.current = step;
      return;
    }

    if (step === 'login') {
      // 未登录：除登录/隐私/账号设置/分享页外，一律先完成登录。
      if (!isLoginExempt(pathname)) {
        navigate(loginRedirect(pathname, search), { replace: true });
      }
      prevStep.current = step;
      return;
    }

    if (step === 'pending') {
      prevStep.current = step;
      return;
    }

    if (step === 'story' || step === 'unlock') {
      const target = onboardingLanding(step, file, progress);
      const justLoggedIn = prevStep.current === 'login';
      const atEntry = isEntryUrl(ENTRY_URL) && !entered.current;
      if (atEntry || justLoggedIn) {
        entered.current = true;
        const current = `${pathname}${search}`;
        if (current !== target) {
          navigate(target, { replace: true });
        }
      }
      prevStep.current = step;
      return;
    }

    // 完全自由：登录门禁页完成后回到原目标或地图；隐私页保留（可从设置回看）。
    if (pathname === '/play/login') {
      const params = new URLSearchParams(search);
      navigate(safeReturnPath(params.get('return')), { replace: true });
    }
    prevStep.current = step;
  }, [mode, ready, error, state.step, pathname, search, file, progress, navigate]);

  // 启动时地图只是跳板。等门禁分流后才挂载地图并处理到达任务。
  return mode !== 'demo' && !error && pathname === '/play/map' &&
    isEntryUrl(ENTRY_URL) && !entered.current && (!ready || state.step !== 'free');
}
