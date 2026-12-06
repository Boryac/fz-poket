// 「养成」路由：已登录时由常驻的 CaizongFrame 覆盖显示，这里只负责未登录提示。
import { Link } from 'react-router-dom';
import { PageEnter } from '@/components/ui/motion';
import { IconArrowRight, IconSprout } from '@/components/ui/Icons';
import { useGameStore } from '@/store/useGameStore';

export default function GrowthPage() {
  const playerId = useGameStore((s) => s.playerId);
  const account = useGameStore((s) => s.account);
  const authenticated = account?.authenticated ?? false;

  if (!playerId || account === null) {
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

  // 已登录：常驻 iframe 层已在 App 中挂载并覆盖此区域。
  return <div className="h-full w-full bg-[var(--surface-0)]" />;
}
