import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { LANDMARK_META, useDioramaStore, type LandmarkMeta } from '@/stores/useDioramaStore';
import { setMuted as setAudioMuted, unlockAudio } from '@/lib/dioramaAudio';

export default function HubPage() {
  const navigate = useNavigate();
  const navTimerRef = useRef<number | null>(null);

  const unlockedActs = useDioramaStore((s) => s.unlockedActs);
  const hoveredLandmark = useDioramaStore((s) => s.hoveredLandmark);
  const quality = useDioramaStore((s) => s.quality);
  const muted = useDioramaStore((s) => s.muted);
  const setMode = useDioramaStore((s) => s.setMode);
  const setHoveredLandmark = useDioramaStore((s) => s.setHoveredLandmark);
  const setFocusTarget = useDioramaStore((s) => s.setFocusTarget);
  const triggerTransitionPulse = useDioramaStore((s) => s.triggerTransitionPulse);
  const requestIntroSequence = useDioramaStore((s) => s.requestIntroSequence);
  const setQuality = useDioramaStore((s) => s.setQuality);
  const setMuted = useDioramaStore((s) => s.setMuted);

  useEffect(() => {
    const onNavigate = (event: Event) => {
      const custom = event as CustomEvent<{ route?: string } | string>;
      const route = typeof custom.detail === 'string' ? custom.detail : custom.detail?.route;
      if (route) {
        navigate(route);
      }
    };
    window.addEventListener('diorama:navigate', onNavigate);
    return () => {
      window.removeEventListener('diorama:navigate', onNavigate);
      if (navTimerRef.current != null) {
        window.clearTimeout(navTimerRef.current);
      }
    };
  }, [navigate]);

  const handleReplayIntro = () => {
    unlockAudio();
    setMode('intro');
    requestIntroSequence();
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
  };

  const handleToggleQuality = () => {
    setQuality(quality === 'high' ? 'medium' : 'high');
  };

  const handleSelectLandmark = (lm: LandmarkMeta) => {
    if (navTimerRef.current != null) {
      window.clearTimeout(navTimerRef.current);
    }
    setFocusTarget({ position: lm.focusPos, target: lm.focusTarget });
    triggerTransitionPulse();
    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null;
      navigate(lm.route);
    }, 450);
  };

  return (
    <div className="diorama-hub-overlay">
      <div className="diorama-topbar">
        <div className="diorama-topbar-group">
          <button
            type="button"
            className="diorama-pill accent"
            onClick={() => navigate('/play/map')}
          >
            2D 探索地图
          </button>
          <button
            type="button"
            className="diorama-pill"
            onClick={handleReplayIntro}
          >
            重播启卷演出
          </button>
        </div>

        <div className="diorama-topbar-group">
          <button
            type="button"
            className="diorama-pill"
            onClick={handleToggleMute}
            aria-pressed={muted}
          >
            {muted ? '静音中' : '音效开启'}
          </button>
          <button
            type="button"
            className="diorama-pill"
            onClick={handleToggleQuality}
          >
            画质 · {quality === 'high' ? '高' : '中'}
          </button>
        </div>
      </div>

      <nav className="diorama-landmark-bar" aria-label="地标快捷导航">
        {LANDMARK_META.map((lm) => {
          const isHovered = hoveredLandmark === lm.id;
          const isUnlocked = unlockedActs.includes(lm.act);
          return (
            <button
              key={lm.id}
              type="button"
              className={`diorama-landmark-pill ${isHovered ? 'active' : ''} ${!isUnlocked ? 'locked' : ''}`}
              onMouseEnter={() => setHoveredLandmark(lm.id)}
              onMouseLeave={() => setHoveredLandmark(null)}
              onFocus={() => setHoveredLandmark(lm.id)}
              onBlur={() => setHoveredLandmark(null)}
              onClick={() => handleSelectLandmark(lm)}
            >
              <span className="diorama-landmark-name">{lm.name}</span>
              <span className="diorama-landmark-sub">{lm.subtitle}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
