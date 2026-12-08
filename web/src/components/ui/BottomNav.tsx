import { motion } from 'framer-motion';
import * as sfx from '@/vendor/openpack/sfx';
import { NavLink, useLocation } from 'react-router-dom';
import { NAV_ITEMS, NAV_UNLOCK, isNavItemActive } from '@/components/ui/nav';
import { prefetchRoute } from '@/components/ui/routePrefetch';
import { useStoryUnlocks } from '@/components/story/useStoryUnlocks';

const ITEMS = NAV_ITEMS;

export function BottomNav({ hidden }: { hidden: boolean }) {
  const { pathname } = useLocation();
  const unlocks = useStoryUnlocks();

  if (hidden) return null;

  // 未解锁的入口不渲染（渐进披露）；地图与「我的」永远可用。
  const items = ITEMS.filter(
    (item) => !NAV_UNLOCK[item.key] || unlocks.includes(NAV_UNLOCK[item.key] as never),
  );

  return (
    <nav
      className="pointer-events-none fixed inset-x-0 bottom-[max(10px,env(safe-area-inset-bottom))] z-40 flex justify-center px-3 lg:hidden"
      aria-label="主导航"
    >
      <div className="pointer-events-auto flex w-full max-w-[520px] items-center gap-1 rounded-full border border-white/90 bg-white/88 p-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.14)] backdrop-blur-2xl">
        {items.map((item) => {
          const forceActive = isNavItemActive(pathname, item.key);
          return (
            <NavLink
              key={item.key}
              to={item.to}
              aria-label={item.label}
              aria-current={forceActive ? 'page' : undefined}
              data-story-anchor={`nav.${item.key}`}
              onPointerEnter={() => prefetchRoute(item.key)}
              onTouchStart={() => prefetchRoute(item.key)}
              onClick={() => sfx.uiTap()}
              className={({ isActive }) => {
                const active = forceActive || isActive;
                return `relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-2 transition-colors ${
                  active ? 'text-white' : 'text-[var(--ink-500)]'
                }`;
              }}
            >
              {({ isActive }) => {
                const active = forceActive || isActive;
                return (
                  <>
                    {active && (
                      <motion.span
                        layoutId="bottom-nav-active"
                        className="absolute inset-0 rounded-full bg-[var(--ink-900)]"
                        transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                      />
                    )}
                    <span className="relative z-10 flex flex-col items-center gap-0.5">
                      <item.Icon size={21} />
                      <span className="text-[10px] font-semibold leading-none">{item.label}</span>
                    </span>
                  </>
                );
              }}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
