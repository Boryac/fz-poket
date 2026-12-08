import { Suspense, lazy, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { BottomNav } from './components/ui/BottomNav';
import { DesktopNav } from './components/ui/DesktopNav';
import { AudioBridge } from './components/ui/AudioBridge';
import { CaizongFrame } from './components/growth/CaizongFrame';
import { StoryCoach } from './components/story/StoryCoach';
import { StoryGate } from './components/story/StoryGate';
import { useOnboardingGate } from './components/OnboardingGate';
import { FULLSCREEN_PREFIXES } from './components/ui/nav';
import { useGameStore } from './store/useGameStore';
import { useStoryStore } from './store/useStoryStore';
import { currentTask, storyRoute } from './data/story';

const MapPage = lazy(() => import('./pages/MapPage'));
const OpenPage = lazy(() => import('./pages/OpenPage'));
const PoiPage = lazy(() => import('./pages/PoiPage'));
const ScanPage = lazy(() => import('./pages/ScanPage'));
const PacksPage = lazy(() => import('./pages/PacksPage'));
const CollectionPage = lazy(() => import('./pages/CollectionPage'));
const BattlePage = lazy(() => import('./pages/BattlePage'));
const StoryPage = lazy(() => import('./pages/StoryPage'));
const CardDetailPage = lazy(() => import('./pages/CardDetailPage'));
const ExchangePage = lazy(() => import('./pages/ExchangePage'));
const RecordsPage = lazy(() => import('./pages/RecordsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const PreferencesPage = lazy(() => import('./pages/PreferencesPage'));
const GrowthPage = lazy(() => import('./pages/GrowthPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage'));
const OddsPage = lazy(() => import('./pages/OddsPage'));
const ShopPage = lazy(() => import('./pages/ShopPage'));
const ResultPage = lazy(() => import('./pages/ResultPage'));
const SharePage = lazy(() => import('./pages/SharePage'));

function Loading() {
  return (
    <div className="flex h-full w-full flex-col gap-4 bg-[var(--surface-50)] p-5" aria-busy="true" aria-label="加载中">
      <div className="h-12 w-full animate-pulse rounded-2xl bg-white/80" />
      <div className="h-40 w-full animate-pulse rounded-2xl bg-white/75" />
      <div className="grid flex-1 grid-cols-2 gap-3">
        <div className="animate-pulse rounded-2xl bg-white/70" />
        <div className="animate-pulse rounded-2xl bg-white/70" />
      </div>
    </div>
  );
}

/**
 * 到达任务所在页面即尝试完成当前步骤：attested 类步骤（陪菜总出门、进养成页等）
 * 靠这一步收尾；带服务端核验的步骤会被服务端温和拒绝，等真实动作后再完成。
 */
function useStoryArrivalProgress() {
  const { pathname } = useLocation();
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const completeCurrentStep = useStoryStore((s) => s.completeCurrentStep);
  const mode = useGameStore((s) => s.mode);

  useEffect(() => {
    if (mode === 'demo' || !file || !progress || progress.skipped) return;
    const task = currentTask(file, progress);
    if (!task) return;
    if (pathname !== storyRoute(task.step.route)) return;
    void completeCurrentStep();
  }, [pathname, file, progress, mode, completeCurrentStep]);
}

export default function App() {
  const { pathname } = useLocation();
  const reduced = Boolean(useReducedMotion());
  const init = useGameStore((s) => s.init);
  const mode = useGameStore((s) => s.mode);
  const loadStory = useStoryStore((s) => s.load);
  const fullscreen = FULLSCREEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  useEffect(() => {
    void init();
  }, [init, mode]);

  useEffect(() => {
    void loadStory();
  }, [loadStory]);

  useOnboardingGate();
  useStoryArrivalProgress();

  return (
    <div className="mx-auto flex h-[100dvh] w-full flex-col overflow-hidden bg-[var(--surface-50)]">
      <AudioBridge />
      {!fullscreen && <DesktopNav />}
      <main className="relative min-h-0 flex-1">
        <Suspense fallback={<Loading />}>
          <motion.div
            key={pathname}
            className="h-full w-full"
            initial={reduced ? false : { opacity: 0.85, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduced ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <Routes>
              <Route path="/play/map" element={<MapPage />} />
              <Route path="/play/poi/:id" element={<PoiPage />} />
              <Route path="/play/scan/:poiId" element={<ScanPage />} />
              <Route path="/play/packs" element={<PacksPage />} />
              <Route path="/play/open/:packId" element={<OpenPage />} />
              <Route path="/play/result/:packId" element={<ResultPage />} />
              <Route path="/play/collection" element={<CollectionPage />} />
              <Route path="/play/battle" element={<StoryGate unlock="battle"><BattlePage /></StoryGate>} />
              <Route path="/play/story" element={<StoryPage />} />
              <Route path="/play/card/:cardId" element={<CardDetailPage />} />
              <Route path="/play/exchange" element={<StoryGate unlock="exchange"><ExchangePage /></StoryGate>} />
              <Route path="/play/records" element={<RecordsPage />} />
              <Route path="/play/growth" element={<StoryGate unlock="growth"><GrowthPage /></StoryGate>} />
              <Route path="/play/settings" element={<SettingsPage />} />
              <Route path="/play/settings/preferences" element={<PreferencesPage />} />
              <Route path="/play/login" element={<LoginPage />} />
              <Route path="/play/privacy" element={<PrivacyPage />} />
              <Route path="/play/odds" element={<StoryGate unlock="shop"><OddsPage /></StoryGate>} />
              <Route path="/play/shop" element={<StoryGate unlock="shop"><ShopPage /></StoryGate>} />
              <Route path="/play/share/:id" element={<SharePage />} />
              <Route path="*" element={<Navigate to="/play/map" replace />} />
            </Routes>
          </motion.div>
        </Suspense>
        {/* 菜总 iframe 首次进入养成才加载，之后常驻：再进来只是显示，不重新加载。 */}
        <CaizongFrame active={pathname.startsWith('/play/growth')} />
        {/* 新手教练只在非沉浸式页面出现（开包/对战/剧情页自行引导）。 */}
        {!fullscreen && <StoryCoach />}
      </main>
      {!fullscreen && <BottomNav hidden={false} />}
    </div>
  );
}
