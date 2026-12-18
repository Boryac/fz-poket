// 常驻的菜总 iframe：首次进入 /play/growth 才加载，之后切走只是隐藏，不重建、不重新 boot。
// 这样二次进入无加载过程，菜总赚到的尘也能通过 caizong:dust 实时回传主程序。
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchGrowthConfig, syncGrowth } from '@/api/endpoints';
import { useGameStore } from '@/store/useGameStore';

type FrameState = 'loading' | 'ready' | 'error';

export function CaizongFrame({ active }: { active: boolean }) {
  const navigate = useNavigate();
  const playerId = useGameStore((s) => s.playerId);
  const authenticated = useGameStore((s) => s.account?.authenticated ?? false);
  const refreshDust = useGameStore((s) => s.refreshDust);
  const frameRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ type: 'caizong:visible', active }, window.location.origin);
  }, [active]);
  const exiting = useRef(false);
  const readyRef = useRef(false);
  const syncResolve = useRef<(() => void) | null>(null);
  const [state, setState] = useState<FrameState>('loading');
  const [src, setSrc] = useState('');
  const [attempt, setAttempt] = useState(0);
  // 进入过一次养成才加载：菜总首屏（脚本 + 场景图）近 900KB，不该跟着主程序
  // 每次冷启动一起下发、和地图瓦片抢带宽。退出登录算新会话。
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (!authenticated) setRequested(false);
    else if (active) setRequested(true);
  }, [active, authenticated]);

  const pullGrowth = useCallback(async () => {
    try {
      const result = await syncGrowth();
      if (Array.isArray(result.dust)) {
        useGameStore.setState({ dust: result.dust });
      }
    } catch {
      // 拉取失败不阻塞 iframe；下次 ready/退出握手会再同步。
    }
  }, []);

  const requestSync = useCallback(async () => {
    const frame = frameRef.current?.contentWindow;
    if (!frame) return;
    frame.postMessage({ type: 'caizong:sync-request' }, window.location.origin);
    await new Promise<void>((resolve) => {
      syncResolve.current = resolve;
      window.setTimeout(() => {
        if (syncResolve.current === resolve) {
          syncResolve.current = null;
          resolve();
        }
      }, 2500);
    });
  }, []);

  // 菜总里程碑 → 主程序的奖励结算原先跟着 iframe ready 触发；iframe 改为按需加载后，
  // 主程序空闲时仍拉一次，奖励到账时机不变。
  useEffect(() => {
    if (!playerId || !authenticated) return;
    const run = () => {
      void pullGrowth();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(run, 1500);
    return () => window.clearTimeout(timer);
  }, [playerId, authenticated, pullGrowth]);

  useEffect(() => {
    if (!playerId || !authenticated || !requested) return;
    let cancelled = false;
    setState('loading');
    readyRef.current = false;
    setSrc('');
    void fetchGrowthConfig()
      .then((config) => {
        if (cancelled) return;
        if (!config.available) {
          setState('error');
          return;
        }
        const target = new URL(config.url, window.location.origin);
        target.searchParams.set('embed', 'fz');
        setSrc(target.toString());
      })
      .catch(() => {
        if (!cancelled) setState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [playerId, authenticated, requested, attempt]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; dust?: number } | null;
      if (data?.type === 'caizong:ready') {
        void refreshDust();
        if (readyRef.current) return;
        readyRef.current = true;
        void pullGrowth();
        return;
      }
      if (data?.type === 'caizong:dust') {
        // 菜总每次存档同步后回传权威尘；主程序立即刷新钱包条。
        void refreshDust();
        return;
      }
      if (data?.type === 'caizong:synced') {
        syncResolve.current?.();
        syncResolve.current = null;
        return;
      }
      if (data?.type === 'caizong:login-required') {
        navigate('/play/login?return=/play/growth');
        return;
      }
      if (data?.type !== 'caizong:back-to-main' || exiting.current) return;
      exiting.current = true;
      void (async () => {
        await requestSync();
        await Promise.race([pullGrowth(), new Promise((resolve) => window.setTimeout(resolve, 1500))]);
        navigate('/play/map');
      })();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [navigate, pullGrowth, requestSync, refreshDust]);

  if (!playerId || !authenticated || !requested) return null;

  return (
    <div className="absolute inset-0 z-20" style={{ display: active ? 'block' : 'none' }}>
      {src && (
        <iframe
          ref={frameRef}
          src={src}
          title="菜总出门"
          className="h-full w-full border-0"
          onLoad={() => {
            frameRef.current?.contentWindow?.postMessage({ type: 'caizong:visible', active }, window.location.origin);
            setState('ready');
            window.setTimeout(() => {
              if (!readyRef.current) {
                readyRef.current = true;
                void pullGrowth();
              }
            }, 4000);
          }}
        />
      )}
      {state !== 'ready' && (
        <div className="absolute inset-0 flex items-center justify-center bg-[var(--surface-0)]">
          {state === 'error' ? (
            <button
              type="button"
              className="rounded-full border border-[var(--line-200)] px-4 py-2 text-[12px] font-bold"
              onClick={() => setAttempt((n) => n + 1)}
            >
              菜总的小店暂时没有加载成功，点击重试
            </button>
          ) : (
            <div className="text-[12px] font-bold" style={{ color: 'var(--ink-500)' }}>
              正在后台准备菜总的小店…
            </div>
          )}
        </div>
      )}
    </div>
  );
}
