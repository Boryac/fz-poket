import { IconCards, IconMapPin, IconPack, IconShield, IconSprout, IconUser } from '@/components/ui/Icons';

/** 隐藏底部/桌面导航的沉浸式路由前缀（App 壳与新手教练共用）。 */
export const FULLSCREEN_PREFIXES = [
  '/pack',
  '/scan',
  '/play/scan',
  '/play/open',
  '/play/poi',
  '/play/result',
  '/play/login',
  '/play/privacy',
  '/play/settings/preferences',
  '/play/shop',
  '/play/share',
  '/play/growth',
  '/play/battle',
  '/play/story',
  '/play/hub',
];

export const NAV_ITEMS = [
  { key: 'map', to: '/play/map', label: '地图', Icon: IconMapPin },
  { key: 'growth', to: '/play/growth', label: '养成', Icon: IconSprout },
  { key: 'open', to: '/play/packs', label: '开包', Icon: IconPack },
  { key: 'collection', to: '/play/collection', label: '图鉴', Icon: IconCards },
  { key: 'battle', to: '/play/battle', label: '对战', Icon: IconShield },
  { key: 'settings', to: '/play/settings', label: '我的', Icon: IconUser },
] as const;

export type NavKey = (typeof NAV_ITEMS)[number]['key'];

/** 功能解锁键：与剧情进度对应，未解锁的导航项不渲染。 */
export type NavUnlockKey = 'open' | 'collection' | 'shop' | 'exchange' | 'battle' | 'growth';

export const NAV_UNLOCK: Partial<Record<NavKey, NavUnlockKey>> = {
  growth: 'growth',
  open: 'open',
  collection: 'collection',
  battle: 'battle',
};

export function isNavItemActive(pathname: string, key: NavKey): boolean {
  if (key === 'open') return pathname.startsWith('/play/open') || pathname.startsWith('/play/packs');
  if (key === 'map') return pathname.startsWith('/play/map');
  if (key === 'growth') return pathname.startsWith('/play/growth');
  if (key === 'collection') return pathname.startsWith('/play/collection') || pathname.startsWith('/play/card');
  if (key === 'battle') return pathname.startsWith('/play/battle');
  if (key === 'settings') return pathname.startsWith('/play/settings');
  return false;
}
