import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { chapterAccess, chapterSession } from '@/data/chapterAccess';
import { HUB_SCROLL, lockedActHint, type HubOrientation, type HubQuality } from '@/data/hub';
import { useHubStore } from '@/stores/useHubStore';
import { useCinemaStore } from '@/stores/useCinemaStore';
import { useStoryStore } from '@/store/useStoryStore';
import { useGameStore } from '@/store/useGameStore';
import { playSfx, unlockAudio } from '@/lib/dioramaAudio';
import { Stage2DFallback } from './Stage2DFallback';
import { HubOverlay } from './HubOverlay';
import type { ProjectedPin } from './StageCamera';

const StageCanvas = lazy(() => import('./StageCanvas').then((m) => ({ default: m.StageCanvas })));
export type Phase = 'hub' | 'flight' | 'light' | 'enter' | 'read';

class CanvasGuard extends Component<{ fallback: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.fallback();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface HubExperienceProps {
  orientation: HubOrientation;
  quality: HubQuality;
  running: boolean;
  coarsePointer: boolean;
}

export function HubExperience({ orientation, quality, running, coarsePointer }: HubExperienceProps) {
  const { pathname, search, key } = useLocation();
  const navigate = useNavigate();
  const story = pathname === '/play/story';
  const hub = pathname === '/play/hub';
  const { loaded, file, progress } = useStoryStore();
  const player = useGameStore((s) => s.playerId);
  const seenKey = 'fz_scroll_lit:' + player;
  const [lost, setLost] = useState(false);
  const flat = quality === 'low' || lost;
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<Phase>('hub');
  const [act, setAct] = useState(1);
  const lastHub = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const [table, setTable] = useState(false);
  const drag = useRef(0);
  const entry = useRef('');
  const target = useRef('');
  const pins = useRef(new Map<string, HTMLElement>());
  const access = useMemo(() => chapterAccess(file, progress), [file, progress]);
  const session = file && chapterSession(file, progress, new URLSearchParams(search).get('act'));
  const chapter = session?.act.no ?? 1;
  const replay = access.completed.includes(act);
  const art = '/assets/hub/poster/act' + act + '-' + orientation + '.webp';
  const setFocus = useHubStore((s) => s.setFocusNodeId);

  useLayoutEffect(() => {
    if (!story && !hub) {
      entry.current = '';
      target.current = '';
      return;
    }
    if (!loaded || entry.current === key) return;
    if (story && !file) {
      setPhase('read');
      return;
    }
    entry.current = key;
    drag.current = 0;
    setFocus(null);
    if (hub) {
      setPhase('hub');
      const requested = Number(new URLSearchParams(search).get('chapter'));
      if (requested >= 1 && requested <= 5 && Number.isInteger(requested)) {
        setAct(requested);
        setTable(false);
      } else setAct(lastHub.current || (progress?.skipped ? 1 : access.current));
    } else {
      setAct(chapter);
      setTable(false);
      let seen = false;
      try {
        seen = localStorage.getItem(seenKey) === '1';
      } catch {
        /* private mode */
      }
      const first =
        file &&
        chapter === 1 &&
        !seen &&
        !progress?.skipped &&
        !progress?.beat &&
        !progress?.steps?.length &&
        (!progress?.actId || progress.actId === 'act1');
      setPhase(first ? (flat ? 'light' : 'flight') : 'read');
    }
    target.current = '';
  }, [loaded, key, story, hub, chapter, access.current, search, seenKey, file, progress, flat, setFocus]);

  useEffect(() => {
    if (phase === 'hub' && hub && loaded) lastHub.current = act;
  }, [phase, hub, loaded, act]);

  useLayoutEffect(() => {
    // 旋屏更换画心时保持已打开的阅读器，避免重置对白、音乐和待保存的书签。
    useCinemaStore.setState((prev) => ({
      storyAct: act,
      storyReady:
        story &&
        loaded &&
        phase === 'read' &&
        act === chapter &&
        (flat || ready || (prev.storyReady && prev.storyAct === act)),
    }));
  }, [story, phase, flat, ready, loaded, act, chapter]);

  const complete = useCallback(() => {
    if (phase === 'flight') {
      setPhase(story ? 'light' : 'hub');
    } else if (phase === 'enter') {
      setPhase('read');
      if (target.current && hub) navigate(target.current);
    }
  }, [phase, story, hub, navigate]);

  useEffect(() => {
    if (flat && (phase === 'flight' || phase === 'enter')) complete();
  }, [flat, phase, complete]);

  const registerPin = useCallback((id: string, el: HTMLElement | null) => {
    if (el) pins.current.set(id, el);
    else pins.current.delete(id);
  }, []);
  const project = useCallback((points: ProjectedPin[]) => {
    for (const { id, x, y, visible } of points) {
      const el = pins.current.get(id);
      if (!el) continue;
      el.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) translate(-50%,-50%)';
      el.style.visibility = visible ? '' : 'hidden';
    }
  }, []);
  const fallback = useCallback(() => setLost(true), []);

  const light = () => {
    unlockAudio();
    playSfx('lantern_ignite');
    try {
      localStorage.setItem(seenKey, '1');
    } catch {
      /* saved story remains authoritative */
    }
    setPhase('enter');
  };
  const enter = () => {
    if (!access.unlocked.includes(act)) {
      useHubStore.getState().setToast(file ? lockedActHint(HUB_SCROLL[act - 1].act) : '暂时无法读取剧情');
      return;
    }
    target.current = '/play/story?act=act' + act + (replay ? '&replay=1' : '&resume=1');
    setPhase('enter');
    playSfx('camera_swoosh');
  };
  const projected = ready && !flat;
  const landing = phase === 'hub' || phase === 'light';
  useEffect(() => {
    if (coarsePointer || !running) return;
    const move = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = 1 - (e.clientY / window.innerHeight) * 2;
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, [coarsePointer, running]);

  return (
    <div className={'hub-experience' + (flat ? ' is-2d' : '')} data-phase={phase} data-act={act} data-table={table}>
      <div className="hub-stage-layer">
        {!flat && loaded && (
          <div className={'hub-canvas-wrap' + (ready ? ' is-ready' : '')}>
            <CanvasGuard fallback={fallback}>
              <Suspense fallback={null}>
                <StageCanvas
                  orientation={orientation}
                  quality={quality === 'high' ? 'high' : 'medium'}
                  running={running}
                  coarsePointer={coarsePointer}
                  onSceneReady={setReady}
                  onContextLost={fallback}
                  onProject={project}
                  phase={phase}
                  act={act}
                  table={table}
                  unlocked={access.unlocked}
                  drag={drag}
                  pointer={pointer}
                  onFinish={complete}
                />
              </Suspense>
            </CanvasGuard>
          </div>
        )}
        {!projected && <Stage2DFallback src={art} />}
        {landing && <div className="hub-atmosphere" aria-hidden="true" />}
      </div>
      {phase === 'hub' && hub && (
        <HubOverlay
          orientation={orientation}
          projected={projected}
          registerPin={registerPin}
          act={act}
          setAct={setAct}
          table={table}
          setTable={setTable}
          drag={drag}
          enter={enter}
          replay={replay}
          title={HUB_SCROLL[act - 1].landmark}
          unlocked={access.unlocked.includes(act)}
          flight={() => {
            setTable(false);
            setPhase('flight');
          }}
        />
      )}
      {phase === 'light' && (
        <button className="cine-light" onClick={light}>
          <span>点亮小坊</span>
          <small>轻触，唤醒榕城</small>
        </button>
      )}
      {(phase === 'flight' || phase === 'enter') && (
        <button className="hub-pill cine-skip" onClick={complete}>
          跳过镜头
        </button>
      )}
    </div>
  );
}
