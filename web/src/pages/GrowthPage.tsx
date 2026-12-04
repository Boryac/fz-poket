// 「养成」入口：同源 iframe 承载菜总出门。账号绑定与数据同步由服务端完成。
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageEnter } from '@/components/ui/motion';
import { IconArrowRight, IconSprout } from '@/components/ui/Icons';
import { fetchGrowthConfig, syncGrowth } from '@/api/endpoints';
import { useGameStore } from '@/store/useGameStore';

type FrameState = 'loading' | 'ready' | 'error';

export default function GrowthPage() {
  const navigate = useNavigate();
  const playerId = useGameStore((s) => s.playerId);
  const account = useGameStore((s) => s.account);
  const authenticated = account?.authenticated ?? false;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const exiting = useRef(false);
  const readyRef = useRef(false);
  const syncResolve = useRef<(() => void) | null>(null);
  const [state, setState] = useState<FrameState>('loading');
  const [src, setSrc] = useState('');
  const [attempt, setAttempt] = useState(0);

  const pullGrowth = useCallback(async () => {
    try {
      const result = await syncGrowth();
      if (Array.isArray(result.dust)) {
        useGameStore.setState({ dust: result.dust });
      }
    } catch {
      // 拉取失败不阻塞 iframe 内的模块界；下次进入/退出握手会再同步。
    }
  }, []);

  // 让 iframe 先把最新存档推上服务端，再让主程序拉快照，避免两边数字差一轮。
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

  useEffect(() => {
    if (!playerId || !authenticated) return;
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
  }, [playerId, authenticated, attempt]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      if (event.origin !== window.location.origin) return;
      const type = (event.data as { type?: string } | null)?.type;
      if (type === 'caizong:ready') {
        if (readyRef.current) return;
        readyRef.current = true;
        void pullGrowth();
        return;
      }
      if (type === 'caizong:synced') {
        syncResolve.current?.();
        syncResolve.current = null;
        return;
      }
      if (type === 'caizong:login-required') {
        navigate('/play/login?return=/play/growth');
        return;
      }
      if (type !== 'caizong:back-to-main' || exiting.current) return;
      exiting.current = true;
      void (async () => {
        await requestSync();
        await Promise.race([
          pullGrowth(),
          new Promise((resolve) => window.setTimeout(resolve, 1500)),
        ]);
        navigate('/play/map');
      })();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [navigate, pullGrowth, requestSync]);

  if (!playerId || (authenticated && state === 'loading' && !src)) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--surface-0)]">
        <div className="flex flex-col items-center gap-3">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--teal)' }}>
            <IconSprout size={26} />
          </span>
          <div className="text-[13px] font-bold">正在进入菜总的小店…</div>
        </div>
      </div>
    );
  }

  if (account === null) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--surface-0)]">
        <div className="text-[13px] font-bold">正在确认主程序账号…</div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <PageEnter className="flex h-full flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-[960px] px-5 pb-32">
          <header className="pb-3 pt-5">
            <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>FZ POKET!</div>
            <h1 className="font-display text-[26px] font-black leading-tight">养成</h1>
          </header>
          <section className="flex min-h-[420px] flex-col items-center justify-center rounded-[26px] border border-dashed border-[var(--line-200)] bg-[var(--surface-0)] px-6 py-12 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--teal)' }}>
              <IconSprout size={36} />
            </div>
            <div className="font-display mt-5 text-[22px] font-black">登录后和菜总一起出门</div>
            <p className="mt-1.5 max-w-[360px] text-[12px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>
              菜总出门是主程序的附属模块，不单独注册账号。登录后小店存档随账号保存在服务端。
            </p>
            <div className="mt-6 flex items-center gap-2">
              <Link
                to="/play/login?return=/play/growth"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--ink-900)] px-5 text-[13px] font-bold text-white"
              >
                登录主程序 <IconArrowRight size={14} />
              </Link>
              <Link
                to="/play/map"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--line-200)] px-5 text-[13px] font-bold"
              >
                返回地图
              </Link>
            </div>
          </section>
        </div>
      </PageEnter>
    );
  }

  if (state === 'error' || !src) {
    return (
      <PageEnter className="flex h-full flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-[960px] px-5 pb-32">
          <header className="pb-3 pt-5">
            <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>FZ POKET!</div>
            <h1 className="font-display text-[26px] font-black leading-tight">养成</h1>
          </header>
          <section className="flex min-h-[420px] flex-col items-center justify-center rounded-[26px] border border-dashed border-[var(--line-200)] bg-[var(--surface-0)] px-6 py-12 text-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--teal)' }}>
              <IconSprout size={36} />
            </div>
            <div className="font-display mt-5 text-[22px] font-black">养成模块暂时没有加载成功</div>
            <p className="mt-1.5 text-[12px]" style={{ color: 'var(--ink-500)' }}>主程序未能加载菜总出门，请稍后重试。</p>
            <div className="mt-6 flex items-center gap-2">
              <button
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--ink-900)] px-5 text-[13px] font-bold text-white"
                onClick={() => setAttempt((n) => n + 1)}
              >
                重新连接 <IconArrowRight size={14} />
              </button>
              <Link
                to="/play/map"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--line-200)] px-5 text-[13px] font-bold"
              >
                返回地图
              </Link>
            </div>
          </section>
        </div>
      </PageEnter>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--surface-0)]">
      <iframe
        ref={frameRef}
        src={src}
        title="菜总出门"
        className="h-full w-full border-0"
        onLoad={() => {
          setState('ready');
          // 菜总准备好后会发 caizong:ready；4 秒兜底避免旧构建/消息丢失时一直不结算。
          window.setTimeout(() => {
            if (!readyRef.current) {
              readyRef.current = true;
              void pullGrowth();
            }
          }, 4000);
        }}
      />
      {state !== 'ready' && (
        <div className="absolute inset-0 flex items-center justify-center bg-[var(--surface-0)]">
          <div className="text-[13px] font-bold">正在进入菜总的小店…</div>
        </div>
      )}
    </div>
  );
}