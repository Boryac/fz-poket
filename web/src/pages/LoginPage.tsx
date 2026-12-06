import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useGameStore } from '@/store/useGameStore';
import { IconArrowLeft, IconLock, IconUser } from '@/components/ui/Icons';
import { useMediaQuery } from '@/hooks/useMediaQuery';

type Tab = 'login' | 'register';

/** 只接受本站 /play/ 下的返回地址，避免开放重定向。 */
function safeReturn(raw: string | null): string {
  if (!raw) return '/play/settings';
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin === window.location.origin && url.pathname.startsWith('/play/')) {
      return url.pathname + url.search + url.hash;
    }
  } catch {
    /* fall through */
  }
  return '/play/settings';
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = safeReturn(params.get('return'));
  const account = useGameStore((s) => s.account);
  const login = useGameStore((s) => s.login);
  const register = useGameStore((s) => s.register);
  const [tab, setTab] = useState<Tab>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 桌面端才有的装饰区：手机上不渲染，也就不为隐藏的卡背图付流量。
  const desktop = useMediaQuery('(min-width: 1024px)');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (tab === 'register' && password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    setBusy(true);
    const message = tab === 'login' ? await login(username, password) : await register(username, password);
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    navigate(returnTo, { replace: true });
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[var(--surface-0)]">
      <header className="flex items-center gap-3 px-5 pb-2 pt-4">
        <Link
          to={returnTo}
          aria-label="返回"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line-200)]"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconArrowLeft size={18} />
        </Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>FZ POKET!</div>
          <h1 className="font-display text-[20px] font-black leading-tight">账号</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1100px] flex-1 px-5 pb-16 pt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:items-center lg:gap-16 lg:px-10 lg:py-10">
        {desktop && (
          <section>
            <div className="text-[11px] font-bold tracking-[2.5px]" style={{ color: 'var(--ink-300)' }}>FZ POKET!</div>
            <h2 className="font-display mt-3 text-[42px] font-black leading-tight">把福州<br />装进口袋</h2>
            <div className="relative mt-10 h-[260px] w-full max-w-[420px] overflow-hidden rounded-[28px] bg-[var(--surface-50)]">
              <img
                src="/assets/cards/card-back-thumb.webp"
                srcSet="/assets/cards/card-back-thumb.webp 360w, /assets/cards/card-back.webp 720w"
                sizes="158px"
                alt=""
                className="absolute left-12 top-8 h-[220px] w-[158px] -rotate-6 rounded-[14px] object-cover shadow-[0_20px_40px_rgba(20,30,50,0.18)]"
              />
              <img
                src="/assets/cards/card-back-thumb.webp"
                srcSet="/assets/cards/card-back-thumb.webp 360w, /assets/cards/card-back.webp 720w"
                sizes="158px"
                alt=""
                className="absolute right-12 top-12 h-[220px] w-[158px] rotate-6 rounded-[14px] object-cover shadow-[0_20px_40px_rgba(20,30,50,0.18)]"
              />
            </div>
          </section>
        )}

        <div className="mx-auto w-full max-w-[440px] lg:mx-0">
        {account?.authenticated ? (
          <div className="rounded-[20px] border border-[var(--line-200)] bg-[var(--surface-0)] p-6 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--surface-100)]">
              <IconUser size={26} />
            </div>
            <div className="mt-3 text-[18px] font-black">{account.username}</div>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--ink-500)' }}>已登录，账号进度保存在服务器。</p>
            <Link
              to={returnTo}
              className="mt-5 flex h-11 items-center justify-center rounded-full bg-[var(--ink-900)] text-[14px] font-bold text-white"
            >
              继续
            </Link>
          </div>
        ) : (
          <>
            <div className="flex rounded-full bg-[var(--surface-50)] p-1">
              {(['login', 'register'] as Tab[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTab(key);
                    setError(null);
                  }}
                  className={`h-10 flex-1 rounded-full text-[13px] font-bold transition-colors ${
                    tab === key ? 'bg-[var(--ink-900)] text-white' : ''
                  }`}
                  style={tab === key ? undefined : { color: 'var(--ink-500)' }}
                >
                  {key === 'login' ? '登录' : '注册'}
                </button>
              ))}
            </div>

            <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
              <label className="block">
                <span className="text-[11px] font-bold tracking-[1px]" style={{ color: 'var(--ink-500)' }}>用户名 / 邮箱</span>
                <div className="mt-1.5 flex items-center gap-2 rounded-[14px] border border-[var(--line-200)] px-3">
                  <IconUser size={18} />
                  <input
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    autoComplete="username"
                    placeholder="3–32 个字符"
                    className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
                  />
                </div>
              </label>
              <label className="block">
                <span className="text-[11px] font-bold tracking-[1px]" style={{ color: 'var(--ink-500)' }}>密码</span>
                <div className="mt-1.5 flex items-center gap-2 rounded-[14px] border border-[var(--line-200)] px-3">
                  <IconLock size={18} />
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                    placeholder="至少 8 位"
                    className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
                  />
                </div>
              </label>
              {tab === 'register' && (
                <label className="block">
                  <span className="text-[11px] font-bold tracking-[1px]" style={{ color: 'var(--ink-500)' }}>确认密码</span>
                  <div className="mt-1.5 flex items-center gap-2 rounded-[14px] border border-[var(--line-200)] px-3">
                    <IconLock size={18} />
                    <input
                      type="password"
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      autoComplete="new-password"
                      placeholder="再次输入密码"
                      className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
                    />
                  </div>
                </label>
              )}

              {error && (
                <div className="rounded-[12px] border p-3 text-[12px]" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}>
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !username || !password}
                className="flex h-12 w-full items-center justify-center rounded-full bg-[var(--ink-900)] text-[15px] font-bold text-white disabled:opacity-40"
              >
                {busy ? '处理中…' : tab === 'login' ? '登录' : '注册并绑定当前进度'}
              </button>
            </form>
          </>
        )}
        </div>
      </main>
    </div>
  );
}