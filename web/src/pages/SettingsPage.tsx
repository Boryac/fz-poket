import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useGameStore } from '@/store/useGameStore';
import { PageHeader } from '@/components/ui/PageHeader';
import {
  IconArrowRight,
  IconBag,
  IconCards,
  IconCheck,
  IconDiamond,
  IconSettings,
  IconWallet,
} from '@/components/ui/Icons';

export default function SettingsPage() {
  const account = useGameStore((s) => s.account);
  const cards = useGameStore((s) => s.cards);
  const packs = useGameStore((s) => s.packs);
  const checkins = useGameStore((s) => s.checkins);
  const dust = useGameStore((s) => s.getDust());

  const uniqueCards = useMemo(() => new Set(cards.map((card) => card.cardDefId)).size, [cards]);
  const opened = packs.filter((pack) => pack.status === 'opened').length;
  const checkinCount = checkins.filter((item) => item.result === 'success').length;
  const joined = account?.createdAt ? new Date(account.createdAt).toLocaleDateString('zh-CN') : '—';
  const initial = account?.authenticated ? account.username.slice(0, 1).toUpperCase() : '旅';

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-[1440px] px-5 pb-32 lg:px-10 lg:pb-12">
        <PageHeader
          title="我的"
          action={
            <span
              className="rounded-full bg-[var(--surface-100)] px-3 py-1.5 text-[11px] font-bold lg:px-4 lg:py-2 lg:text-[12px]"
              style={{ color: 'var(--ink-500)' }}
            >
              {account?.authenticated ? '已登录' : '访客'}
            </span>
          }
        />

      <main className="lg:grid lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start lg:gap-8 xl:gap-10">
        <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:sticky lg:top-24 lg:p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--ink-900)] font-display text-[24px] font-black text-white">
              {initial}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-display truncate text-[21px] font-black">
                {account?.authenticated ? account.username : '未登录的旅人'}
              </div>
              {account?.authenticated && (
                <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-500)' }}>
                  加入于 {joined}
                </div>
              )}
            </div>
            {account?.authenticated ? (
              <IconCheck size={20} className="text-[var(--teal)]" />
            ) : (
              <Link
                to="/play/login"
                className="shrink-0 rounded-full bg-[var(--ink-900)] px-3 py-2 text-[12px] font-bold text-white"
              >
                登录
              </Link>
            )}
          </div>

          <div className="mt-5 grid grid-cols-4 gap-2">
            <Stat icon={<IconCards size={16} />} label="图鉴" value={`${uniqueCards}`} />
            <Stat icon={<IconBag size={16} />} label="已开包" value={`${opened}`} />
            <Stat icon={<IconDiamond size={16} />} label="停留" value={`${checkinCount}`} />
            <Stat icon={<IconWallet size={16} />} label="坊巷尘" value={`${dust}`} />
          </div>
        </section>

        <div className="mt-4 space-y-4 lg:mt-0">
          <section className="rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-2">
            <Link
              to="/play/settings/preferences"
              className="flex items-center gap-3 rounded-[16px] px-3 py-3.5 transition-colors hover:bg-[var(--surface-50)] lg:px-4 lg:py-4"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-50)]" style={{ color: 'var(--ink-900)' }}>
                <IconSettings size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-bold lg:text-[15px]">设置</span>
                <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--ink-500)' }}>
                  账号与安全 · 音效 · 记录与公示
                </span>
              </span>
              <IconArrowRight size={16} />
            </Link>
          </section>

          <div className="pt-2 text-center text-[10px] lg:text-left" style={{ color: 'var(--ink-300)' }}>
            FZ Poket! · v1.0
          </div>
        </div>
      </main>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-[var(--surface-50)] px-2 py-2.5 text-center">
      <div className="flex justify-center" style={{ color: 'var(--ink-500)' }}>{icon}</div>
      <div className="mt-1 text-[17px] font-black leading-none">{value}</div>
      <div className="mt-1 text-[9px]" style={{ color: 'var(--ink-500)' }}>{label}</div>
    </div>
  );
}
