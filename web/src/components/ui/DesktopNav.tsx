import { Link, NavLink, useLocation } from 'react-router-dom';
import { useGameStore } from '@/store/useGameStore';
import { IconDiamond } from '@/components/ui/Icons';
import { NAV_ITEMS, NAV_UNLOCK, isNavItemActive } from '@/components/ui/nav';
import { prefetchRoute } from '@/components/ui/routePrefetch';
import { useStoryUnlocks } from '@/components/story/useStoryUnlocks';
import { avatarSrc } from '@/data/avatars';

export function DesktopNav() {
  const { pathname } = useLocation();
  const dust = useGameStore((s) => s.getDust());
  const account = useGameStore((s) => s.account);
  const unlocks = useStoryUnlocks();
  const displayName = account?.displayName || account?.username || '';
  const initial = account?.authenticated ? displayName.slice(0, 1).toUpperCase() : '旅';
  const avatar = avatarSrc(account?.avatar);

  const items = NAV_ITEMS.filter(
    (item) => !NAV_UNLOCK[item.key] || unlocks.includes(NAV_UNLOCK[item.key] as never),
  );
  const exchangeOpen = unlocks.includes('exchange');

  return (
    <header className="hidden h-16 shrink-0 items-center gap-7 border-b border-[var(--line-200)] bg-[var(--surface-0)]/95 px-8 lg:flex xl:px-10">
      <Link to="/play/map" className="flex shrink-0 items-baseline gap-2.5" aria-label="FZ Poket 首页">
        <span className="font-display text-[19px] font-black tracking-[0.4px]">FZ POKET!</span>
        <span className="text-[10px] font-semibold tracking-[1.5px]" style={{ color: 'var(--ink-300)' }}>
          福州文旅集卡
        </span>
      </Link>

      <nav className="flex h-full items-center gap-1" aria-label="主导航">
        {items.map((item) => {
          const forceActive = isNavItemActive(pathname, item.key);
          return (
            <NavLink
              key={item.key}
              to={item.to}
              data-story-anchor={`nav.${item.key}`}
              onPointerEnter={() => prefetchRoute(item.key)}
              onTouchStart={() => prefetchRoute(item.key)}
              className={({ isActive }) => {
                const active = forceActive || isActive;
                return `relative flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-bold transition-colors ${
                  active ? 'bg-[var(--ink-900)] text-white' : 'text-[var(--ink-500)] hover:bg-[var(--surface-50)] hover:text-[var(--ink-900)]'
                }`;
              }}
            >
              {({ isActive }) => {
                const active = forceActive || isActive;
                return (
                  <>
                    <item.Icon size={15} />
                    <span>{item.label}</span>
                    {active && <span className="absolute inset-x-3 -bottom-[13px] h-[2px] rounded-full bg-[var(--lime)]" />}
                  </>
                );
              }}
            </NavLink>
          );
        })}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {exchangeOpen && (
          <Link
            to="/play/exchange"
            aria-label={`坊巷尘 ${dust}`}
            className="flex h-9 items-center gap-1.5 rounded-full bg-[var(--surface-50)] px-3 text-[11px] font-bold transition-colors hover:bg-[var(--surface-100)]"
          >
            <IconDiamond size={12} className="text-[var(--gold)]" />
            {dust}
          </Link>
        )}
        <Link
          to="/play/settings"
          aria-label="我的"
          className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-[var(--ink-900)] font-display text-[13px] font-black text-white transition-transform hover:scale-105"
        >
          {avatar ? <img src={avatar} alt="" className="h-full w-full object-contain" /> : initial}
        </Link>
      </div>
    </header>
  );
}
