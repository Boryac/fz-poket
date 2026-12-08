const prefetched = new Set<string>();

const LOADERS: Record<string, () => Promise<unknown>> = {
  map: () => import('@/pages/MapPage'),
  packs: () => import('@/pages/PacksPage'),
  collection: () => import('@/pages/CollectionPage'),
  battle: () => import('@/pages/BattlePage'),
  growth: () => import('@/pages/GrowthPage'),
  shop: () => import('@/pages/ShopPage'),
  exchange: () => import('@/pages/ExchangePage'),
  settings: () => import('@/pages/SettingsPage'),
};

/** 悬停/触摸导航项时按需预热对应路由 chunk，兼顾切换速度与零首屏带宽浪费。 */
export function prefetchRoute(key: string): void {
  if (prefetched.has(key)) return;
  const loader = LOADERS[key];
  if (!loader) return;
  prefetched.add(key);
  void loader().catch(() => {
    prefetched.delete(key);
  });
}
