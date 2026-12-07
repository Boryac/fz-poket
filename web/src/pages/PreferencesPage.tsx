import { useState } from 'react';
import * as sfx from '@/vendor/openpack/sfx';
import { playQuietCue } from '@/audio/quiet';
import { Link } from 'react-router-dom';
import { useGameStore } from '@/store/useGameStore';
import { readRecovery } from '@/api/endpoints';
import { avatarSrc } from '@/data/avatars';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCopy,
  IconDoc,
  IconInfo,
  IconLock,
  IconLogout,
  IconUser,
} from '@/components/ui/Icons';

export default function PreferencesPage() {
  const soundEnabled = useGameStore((s) => s.soundEnabled);
  const toggleSound = useGameStore((s) => s.toggleSound);
  const account = useGameStore((s) => s.account);
  const logout = useGameStore((s) => s.logout);
  const changePassword = useGameStore((s) => s.changePassword);
  const [copied, setCopied] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [pwdMessage, setPwdMessage] = useState<string | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [logoutConfirm, setLogoutConfirm] = useState(false);

  const recovery = account?.recoverySecret || readRecovery();
  const displayName = account?.displayName || account?.username || '';
  const initial = account?.authenticated ? displayName.slice(0, 1).toUpperCase() : '旅';
  const avatar = avatarSrc(account?.avatar);

  const copyRecovery = async () => {
    if (!recovery) return;
    try {
      await navigator.clipboard.writeText(recovery);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPwdMessage(null);
    setPwdBusy(true);
    const message = await changePassword(current, next);
    setPwdBusy(false);
    setPwdMessage(message ?? '密码已更新');
    if (!message) {
      setCurrent('');
      setNext('');
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <header className="mx-auto flex w-full max-w-[1200px] items-center gap-3 px-5 pb-3 pt-5 lg:px-10 lg:pb-5 lg:pt-7">
        <Link
          to="/play/settings"
          aria-label="返回我的"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line-200)] transition-colors hover:bg-[var(--surface-50)]"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconArrowLeft size={18} />
        </Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px] lg:hidden" style={{ color: 'var(--ink-500)' }}>FZ POKET!</div>
          <h1 className="font-display text-[24px] font-black leading-tight lg:text-[34px]">设置</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-5 pb-32 lg:px-10 lg:pb-12">
        <div className="lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start lg:gap-8 xl:gap-10">
        <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:sticky lg:top-24 lg:p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[15px] font-black">账号与安全</h2>
            {account?.authenticated && (
              <button
                type="button"
                onClick={() => setPwdOpen((value) => !value)}
                className="text-[11px] font-bold"
                style={{ color: 'var(--teal)' }}
              >
                {pwdOpen ? '收起' : '修改密码'}
              </button>
            )}
          </div>

          {!account?.authenticated && (
            <div className="mt-3 flex items-center gap-3 rounded-[14px] bg-[var(--surface-50)] p-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-0)] font-display text-[16px] font-black">
                {initial}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-bold">未登录的旅人</div>
                <div className="mt-0.5 text-[10px]" style={{ color: 'var(--ink-500)' }}>
                  绑定账号后，换设备登录可继续使用同一进度。
                </div>
              </div>
              <Link to="/play/login?return=/play/settings/preferences" className="shrink-0 text-[11px] font-bold" style={{ color: 'var(--teal)' }}>
                去登录
              </Link>
            </div>
          )}

          {account?.authenticated && (
            <>
              <div className="mt-3 flex items-center gap-3 rounded-[14px] bg-[var(--surface-50)] p-3">
                {avatar ? (
                  <img src={avatar} alt="" className="h-10 w-10 shrink-0 rounded-full bg-[var(--surface-0)] object-contain" />
                ) : (
                  <IconUser size={18} />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-bold">{displayName || account.username}</div>
                  <div className="truncate text-[10px]" style={{ color: 'var(--ink-500)' }}>ID {account.playerId.slice(0, 12)}…</div>
                </div>
                {logoutConfirm ? (
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="rounded-full bg-[var(--danger)] px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      确认退出
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogoutConfirm(false)}
                      className="rounded-full bg-[var(--surface-0)] px-3 py-1.5 text-[11px] font-bold"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setLogoutConfirm(true)} className="flex shrink-0 items-center gap-1 text-[11px] font-bold" style={{ color: 'var(--ink-500)' }}>
                    <IconLogout size={14} /> 退出
                  </button>
                )}
              </div>

              {pwdOpen && (
                <form onSubmit={(event) => void submitPassword(event)} className="mt-3 space-y-2 rounded-[14px] border border-[var(--line-200)] p-3">
                  <input
                    type="password"
                    value={current}
                    onChange={(event) => setCurrent(event.target.value)}
                    placeholder="当前密码"
                    autoComplete="current-password"
                    className="h-10 w-full rounded-[10px] border border-[var(--line-200)] px-3 text-[13px] outline-none"
                  />
                  <input
                    type="password"
                    value={next}
                    onChange={(event) => setNext(event.target.value)}
                    placeholder="新密码（至少 8 位）"
                    autoComplete="new-password"
                    className="h-10 w-full rounded-[10px] border border-[var(--line-200)] px-3 text-[13px] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={pwdBusy || !current || !next}
                    className="h-10 w-full rounded-full bg-[var(--ink-900)] text-[12px] font-bold text-white disabled:opacity-40"
                  >
                    {pwdBusy ? '提交中…' : '更新密码'}
                  </button>
                  {pwdMessage && <div className="text-center text-[11px]" style={{ color: pwdMessage.includes('已更新') ? 'var(--teal)' : 'var(--danger)' }}>{pwdMessage}</div>}
                </form>
              )}
            </>
          )}

          <div className="mt-3 rounded-[14px] border border-dashed border-[var(--line-200)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold">恢复码</div>
                <div className="mt-0.5 truncate text-[10px]" style={{ color: 'var(--ink-500)' }}>{recovery || '首次连接服务器后生成'}</div>
              </div>
              <button
                type="button"
                onClick={() => void copyRecovery()}
                disabled={!recovery}
                className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--surface-50)] px-3 py-1.5 text-[11px] font-bold disabled:opacity-40"
              >
                <IconCopy size={13} /> {copied ? '已复制' : '复制'}
              </button>
            </div>
          </div>
        </section>

        <div className="mt-4 space-y-4 lg:mt-0">
        <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:p-6">
          <h2 className="font-display text-[15px] font-black lg:text-[17px]">音效设置</h2>
          <div className="mt-1">
            <ToggleRow title="音效" desc="开包、翻牌与结算音效" value={soundEnabled} onChange={(value) => {
              toggleSound();
              if (value) {
                sfx.uiToggle();
                void playQuietCue('pearl', 0.25);
              }
            }} />
            <p className="mt-2 px-1 text-[10px] leading-relaxed" style={{ color: 'var(--ink-300)' }}>
              界面音效由 Quiet FX / SFXMint 角色映射与 Kenney CC0 采样组成；开包 BGM 仅在撕包至翻牌完成期间播放。
            </p>
          </div>
        </section>

        <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-3 lg:p-4">
          <h2 className="font-display px-3 pb-1 pt-2 text-[15px] font-black lg:text-[17px]">记录与公示</h2>
          <LinkRow to="/play/records" label="签到与开包记录" icon={<IconDoc size={16} />} />
          <LinkRow to="/play/odds" label="概率公示" icon={<IconInfo size={16} />} />
        </section>

        <div className="mt-6 flex items-center justify-center gap-1.5 text-[10px] lg:justify-start" style={{ color: 'var(--ink-300)' }}>
          <IconLock size={11} /> 账号信息仅用于进度同步
        </div>
        </div>
        </div>
      </main>
    </div>
  );
}

function LinkRow({ to, label, icon }: { to: string; label: string; icon: React.ReactNode }) {
  return (
    <Link to={to} className="flex items-center gap-3 rounded-[14px] px-3 py-3 text-[13px] font-bold active:bg-[var(--surface-50)]">
      <span style={{ color: 'var(--ink-500)' }}>{icon}</span>
      <span className="flex-1">{label}</span>
      <IconArrowRight size={15} />
    </Link>
  );
}

function ToggleRow({
  title,
  desc,
  value,
  onChange,
}: {
  title: string;
  desc: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--line-200)] py-3 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[13px] font-bold">{title}</div>
        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-500)' }}>{desc}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-label={title}
          onClick={() => onChange(!value)}
          className="relative h-7 w-12 rounded-full transition-colors"
          style={{ background: value ? 'var(--teal)' : 'var(--ink-300)' }}
        >
          <span className="absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all" style={{ left: value ? 22 : 2 }} />
        </button>
      </div>
    </div>
  );
}
