// 「我的」页的主程序 ↔ 菜总出门联动卡：绑定状态与旅行进度。
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchGrowthStatus } from '@/api/endpoints';
import { useGameStore } from '@/store/useGameStore';
import { IconArrowRight, IconSprout } from '@/components/ui/Icons';
import type { GrowthStatus } from '@/types';

export function CaizongLinkCard() {
  const playerId = useGameStore((s) => s.playerId);
  const authenticated = useGameStore((s) => s.account?.authenticated ?? false);
  const [status, setStatus] = useState<GrowthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const lastLoadAt = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (!playerId || !authenticated) {
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    try {
      const next = await fetchGrowthStatus();
      setStatus(next);
    } catch {
      setStatus({ linked: false, available: false, url: '/caizong/' });
    } finally {
      if (!silent) setLoading(false);
      lastLoadAt.current = Date.now();
    }
  }, [playerId, authenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  // 从养成返回/切回本页时刷新，避免卡片停留在上一份快照。
  // 挂载后页面立刻可见会连发 focus/visibilitychange，紧跟首次加载时跳过，避免重复请求。
  useEffect(() => {
    const refresh = () => {
      if (Date.now() - lastLoadAt.current < 1500) return;
      if (document.visibilityState === 'visible') void load(true);
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  const caizong = status?.caizong;
  const linked = Boolean(authenticated && status?.linked && caizong);
  const stateText = !authenticated
    ? '未登录'
    : loading
      ? '载入中'
      : linked
        ? '已同步'
        : status?.available
          ? '待开启'
          : '未连线';

  return (
    <Link
      to={authenticated ? '/play/growth' : '/play/login?return=/play/growth'}
      className="mt-4 flex items-center gap-3 rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] px-4 py-3.5 active:bg-[var(--surface-50)]"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#eef4e4]" style={{ color: '#4d6b2f' }}>
        <IconSprout size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="block text-[14px] font-bold">菜总出门</span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-bold"
            style={{ background: linked ? '#dcebcf' : 'var(--surface-100)', color: linked ? '#3f6423' : 'var(--ink-500)' }}
          >
            {stateText}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-[11px]" style={{ color: 'var(--ink-500)' }}>
          {!authenticated
            ? '登录主程序后，菜总的小店随账号同行'
            : linked && caizong
              ? `${caizong.name || '菜总的朋友'} · 明信片 ${caizong.postcards} · 出行 ${caizong.trips} · 区县 ${caizong.stamps}/13`
              : status?.available
                ? '进入养成，菜总会在同一份账号存档里出发'
                : '养成模块暂时不可用'}
        </span>
      </span>
      <IconArrowRight size={16} />
    </Link>
  );
}