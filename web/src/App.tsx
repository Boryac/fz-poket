import { Suspense, lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { BottomNav } from './components/ui/BottomNav';
import { DesktopNav } from './components/ui/DesktopNav';
import { AudioBridge } from './components/ui/AudioBridge';
import { CaizongFrame } from './components/growth/CaizongFrame';
import { useGameStore } from './store/useGameStore';

const MapPage = lazy(() => import('./pages/MapPage'));
const OpenPage = lazy(() => import('./pages/OpenPage'));
const PoiPage = lazy(() => import('./pages/PoiPage'));
const ScanPage = lazy(() => import('./pages/ScanPage'));
const PacksPage = lazy(() => import('./pages/PacksPage'));
const CollectionPage = lazy(() => import('./pages/CollectionPage'));
const BattlePage = lazy(() => import('./pages/BattlePage'));
const CardDetailPage = lazy(() => import('./pages/CardDetailPage'));
const ExchangePage = lazy(() => import('./pages/ExchangePage'));
const RecordsPage = lazy(() => import('./pages/RecordsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const PreferencesPage = lazy(() => import('./pages/PreferencesPage'));
const GrowthPage = lazy(() => import('./pages/GrowthPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const OddsPage = lazy(() => import('./pages/OddsPage'));
const ShopPage = lazy(() => import('./pages/ShopPage'));
const ResultPage = lazy(() => import('./pages/ResultPage'));
const SharePage = lazy(() => import('./pages/SharePage'));

function Loading() {
  return (
    <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-500)' }}>
      加载中…
    </div>
  );
}

const FULLSCREEN_PREFIXES = ['/pack', '/scan', '/play/scan', '/play/open', '/play/poi', '/play/result', '/play/login', '/play/settings/preferences', '/play/shop', '/play/share', '/play/growth', '/play/battle'];

export default function App() {
  const { pathname } = useLocation();
  const init = useGameStore((s) => s.init);
  const mode = useGameStore((s) => s.mode);
  const fullscreen = FULLSCREEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  useEffect(() => {
    void init();
  }, [init, mode]);

  return (
    <div className="mx-auto flex h-[100dvh] w-full flex-col overflow-hidden bg-[var(--surface-50)]">
      <AudioBridge />
      {!fullscreen && <DesktopNav />}
      <main className="relative min-h-0 flex-1">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/play/map" element={<MapPage />} />
            <Route path="/play/poi/:id" element={<PoiPage />} />
            <Route path="/play/scan/:poiId" element={<ScanPage />} />
            <Route path="/play/packs" element={<PacksPage />} />
            <Route path="/play/open/:packId" element={<OpenPage />} />
            <Route path="/play/result/:packId" element={<ResultPage />} />
            <Route path="/play/collection" element={<CollectionPage />} />
            <Route path="/play/battle" element={<BattlePage />} />
            <Route path="/play/card/:cardId" element={<CardDetailPage />} />
            <Route path="/play/exchange" element={<ExchangePage />} />
            <Route path="/play/records" element={<RecordsPage />} />
            <Route path="/play/growth" element={<GrowthPage />} />
            <Route path="/play/settings" element={<SettingsPage />} />
            <Route path="/play/settings/preferences" element={<PreferencesPage />} />
            <Route path="/play/login" element={<LoginPage />} />
            <Route path="/play/odds" element={<OddsPage />} />
            <Route path="/play/shop" element={<ShopPage />} />
            <Route path="/play/share/:id" element={<SharePage />} />
            <Route path="*" element={<Navigate to="/play/map" replace />} />
          </Routes>
        </Suspense>
        {/* 菜总 iframe 首次进入养成才加载，之后常驻：再进来只是显示，不重新加载。 */}
        <CaizongFrame active={pathname.startsWith('/play/growth')} />
      </main>
      {!fullscreen && <BottomNav hidden={false} />}
    </div>
  );
}