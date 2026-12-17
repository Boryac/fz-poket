import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { HUB_STAGE_ACT1, type HubOrientation, type HubQuality } from '@/data/hub';
import { HubOverlay } from './HubOverlay';
import { Stage2DFallback } from './Stage2DFallback';
import type { ProjectedPin } from './StageCamera';

// 3D 运行时（three/R3F）只在真正需要 WebGL 舞台时按需加载：
// 非 Hub 路由不加载；reduced-motion / WebGL 不可用的 2D 兜底也不加载 diorama3d chunk。
const StageCanvas = lazy(() =>
  import('./StageCanvas').then((mod) => ({ default: mod.StageCanvas })),
);

export interface HubExperienceProps {
  orientation: HubOrientation;
  quality: HubQuality;
  running: boolean;
  coarsePointer: boolean;
}

export function HubExperience({ orientation, quality, running, coarsePointer }: HubExperienceProps) {
  const [sceneReady, setSceneReady] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const pinEls = useRef(new Map<string, HTMLElement>());

  const use2D = quality === 'low' || contextLost;

  useEffect(() => {
    setSceneReady(false);
  }, [orientation]);

  const registerPin = useCallback((id: string, el: HTMLElement | null) => {
    if (el) pinEls.current.set(id, el);
    else pinEls.current.delete(id);
  }, []);

  // 舞台每帧把 3D 锚点投影成屏幕像素；这里直接写 DOM transform，不触发 React 重渲染。
  const handleProject = useCallback((pins: ProjectedPin[]) => {
    for (const pin of pins) {
      const el = pinEls.current.get(pin.id);
      if (!el) continue;
      el.style.transform = `translate3d(${pin.x.toFixed(1)}px, ${pin.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = pin.visible ? '' : '0';
      el.style.pointerEvents = pin.visible ? '' : 'none';
    }
  }, []);

  const handleSceneReady = useCallback(() => setSceneReady(true), []);
  const handleContextLost = useCallback(() => setContextLost(true), []);

  // 场景就绪前热点用 cover 像素布局（和 poster 对齐）；就绪后切到每帧 3D 投影。
  const projected = !use2D && sceneReady;

  return (
    <div className={`hub-experience ${use2D ? 'is-2d' : ''}`}>
      <div className="hub-stage-layer">
        {use2D ? (
          <Stage2DFallback orientation={orientation} />
        ) : (
          <>
            <div className={`hub-canvas-wrap ${sceneReady ? 'is-ready' : ''}`}>
              <Suspense fallback={null}>
                <StageCanvas
                  orientation={orientation}
                  quality={quality === 'high' ? 'high' : 'medium'}
                  running={running}
                  coarsePointer={coarsePointer}
                  onSceneReady={handleSceneReady}
                  onContextLost={handleContextLost}
                  onProject={handleProject}
                />
              </Suspense>
            </div>
            <img
              className={`hub-poster ${sceneReady ? 'is-hidden' : 'is-visible'}`}
              src={HUB_STAGE_ACT1.poster[orientation]}
              alt=""
              draggable={false}
            />
          </>
        )}
        <div className="hub-atmosphere" aria-hidden="true" />
      </div>
      <HubOverlay orientation={orientation} projected={projected} registerPin={registerPin} />
    </div>
  );
}
