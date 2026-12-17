import { useLocation } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { readHubEnv, loadDailyLanterns, resolveHubQuality, type HubOrientation, type HubQuality } from '@/data/hub';
import { useHubStore } from '@/stores/useHubStore';
import { useGameStore } from '@/store/useGameStore';
import { pauseAmbient, preloadSfx, resumeAmbient, setMuted, startAmbient, unlockAudio } from '@/lib/dioramaAudio';
import { HubExperience } from './HubExperience';
import '@/styles/hub.css';

function getOrientation(): HubOrientation {
  if (typeof window === 'undefined') return 'landscape';
  return window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait';
}

function useOrientation(): HubOrientation {
  const [orientation, setOrientation] = useState<HubOrientation>(() => getOrientation());
  useEffect(() => {
    const onResize = () => setOrientation(getOrientation());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return orientation;
}

export interface HubStageHostProps {
  /** 当前是否处于长卷或剧情；false 时冻结保活（暂停 rAF/音频，保留 WebGL Context） */
  active: boolean;
}

/**
 * 灯箱宿主：首次进入长卷或剧情才由 App lazy 挂载；之后常驻。
 * - 切到开包/图鉴/商店等子页：Canvas 冻结（frameloop='never'）+ 隐藏 + 暂停氛围音，Context 不销毁。
 * - 返回 Hub：直接恢复，无重建卡顿。
 */
export default function HubStageHost({ active }: HubStageHostProps) {
  const orientation = useOrientation();
  const ambient = useLocation().pathname === '/play/hub';
  const [env] = useState(readHubEnv);
  const [documentVisible, setDocumentVisible] = useState(() =>
    typeof document === 'undefined' ? true : !document.hidden,
  );

  const qualityOverride = useHubStore((s) => s.qualityOverride);
  const setResolvedQuality = useHubStore((s) => s.setResolvedQuality);
  const resolvedQuality: HubQuality = useMemo(() => resolveHubQuality(qualityOverride, env), [qualityOverride, env]);

  const soundEnabled = useGameStore((s) => s.soundEnabled);
  const unlockedRef = useRef(false);

  useEffect(() => {
    setResolvedQuality(resolvedQuality);
  }, [resolvedQuality, setResolvedQuality]);

  useEffect(() => {
    const onVisibility = () => setDocumentVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    setMuted(!soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    preloadSfx(['camera_swoosh', 'lantern_ignite', 'intro_whoosh']);
  }, []);

  // 首次用户手势解锁音频（自动播放策略）
  useEffect(() => {
    const onGesture = () => {
      if (unlockedRef.current) return;
      unlockedRef.current = true;
      unlockAudio();
      if (ambient && !document.hidden && soundEnabled) startAmbient();
    };
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [ambient, soundEnabled]);

  // 保活冻结：离开 Hub 或切后台时暂停氛围音；回来时接着播
  useEffect(() => {
    if (!ambient || !documentVisible || !soundEnabled) {
      pauseAmbient();
      return;
    }
    if (unlockedRef.current) resumeAmbient();
  }, [ambient, documentVisible, soundEnabled]);

  useEffect(() => {
    if (!active || !documentVisible) return;
    let timer: number;
    const refresh = () => {
      useHubStore.setState({ lanternsLit: loadDailyLanterns() });
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refresh, midnight.getTime() - Date.now());
    };
    refresh();
    return () => window.clearTimeout(timer);
  }, [active, documentVisible]);

  // 离开 Hub 时清掉聚焦/浮层，回来是干净的 hero 机位
  useEffect(() => {
    if (!ambient) useHubStore.getState().resetTransient();
  }, [ambient]);

  const running = active && documentVisible && resolvedQuality !== 'low';

  return (
    <div className={`hub-root ${active ? 'is-active' : 'is-paused'}`} aria-hidden={!active} inert={!active}>
      <HubExperience
        orientation={orientation}
        quality={resolvedQuality}
        running={running}
        coarsePointer={env.coarsePointer}
      />
    </div>
  );
}
