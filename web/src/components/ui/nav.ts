import { IconCards, IconMapPin, IconPack, IconShield, IconSprout, IconUser } from '@/components/ui/Icons';

export const NAV_ITEMS = [
  { key: 'map', to: '/play/map', label: '地图', Icon: IconMapPin },
  { key: 'growth', to: '/play/growth', label: '养成', Icon: IconSprout },
  { key: 'open', to: '/play/packs', label: '开包', Icon: IconPack },
  { key: 'collection', to: '/play/collection', label: '图鉴', Icon: IconCards },
  { key: 'battle', to: '/play/battle', label: '对战', Icon: IconShield },
  { key: 'settings', to: '/play/settings', label: '我的', Icon: IconUser },
] as const;

export type NavKey = (typeof NAV_ITEMS)[number]['key'];

export function isNavItemActive(pathname: string, key: NavKey): boolean {
  if (key === 'open') return pathname.startsWith('/play/open') || pathname.startsWith('/play/packs');
  if (key === 'map') return pathname.startsWith('/play/map');
  if (key === 'growth') return pathname.startsWith('/play/growth');
  if (key === 'collection') return pathname.startsWith('/play/collection') || pathname.startsWith('/play/card');
  if (key === 'battle') return pathname.startsWith('/play/battle');
  if (key === 'settings') return pathname.startsWith('/play/settings');
  return false;
}
