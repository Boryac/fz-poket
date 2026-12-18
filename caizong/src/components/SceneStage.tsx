// 全出血手绘场景引擎：纯净背景图 + 环境时段/雨天叠层 + 自然热点（邮筒信封/菜园熟果微标）+ 角色/访客层。
// 仅在安全区内裁切，超宽屏使用同图柔焦补边。
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useGame } from '../game/store';
import { plotRemainingMs, tripRemainingMs } from '../game/logic';
import { timeTintOf } from '../game/caizongBehavior';
import { weatherOf } from '../game/calendar';
import { HOTSPOTS, type HotspotKind } from '../game/sceneCoords';
import { useScene } from '../game/sceneState';
import { useNow } from '../hooks/useNow';
import '../styles/scene.css';

interface FrameSize {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
}

export function measureFrame(width: number, height: number): FrameSize {
  const orientation = width >= height ? 'landscape' : 'portrait';
  const ratio = orientation === 'landscape' ? 16 / 9 : 9 / 16;
  const w = Math.min(
    Math.max(width, height * ratio),
    width * (orientation === 'portrait' ? 1.23 : 1.45),
    height * ratio * (orientation === 'portrait' ? 1.45 : 1.24),
  );
  return { width: w, height: w / ratio, orientation };
}

interface Props {
  onHotspot: (kind: HotspotKind, label: string) => void;
  children?: (orientation: 'portrait' | 'landscape') => ReactNode;
}

export const SceneStage = memo(function SceneStage({ onHotspot, children }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<FrameSize>({ width: 0, height: 0, orientation: 'portrait' });
  const scene = useScene((s) => s.scene);
  const now = useNow();
  useLayoutEffect(() => {
    if (!frame.width) return;
    const image = new Image();
    image.src =
      'assets/caizong-v1/backgrounds/' +
      (frame.orientation === 'portrait' ? 'tall' : 'wide') +
      (scene === 'yard' ? 0 : 1) +
      '.webp';
    void image.decode().catch(() => {});
  }, [scene, frame.orientation, !!frame.width]);
  const trip = useGame((s) => s.trip);
  const timeScale = useGame((s) => s.timeScale);
  const mailbox = useGame((s) => s.mailbox);
  const garden = useGame((s) => s.garden);
  const cloverPatch = useGame((s) => s.cloverPatch);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setFrame(measureFrame(rect.width, rect.height));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const orientation = frame.orientation;
  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const isAway = !!trip && remaining > 0;
  const bg =
    'assets/caizong-v1/backgrounds/' +
    (orientation === 'portrait' ? 'tall' : 'wide') +
    (scene === 'yard' ? 1 : 0) +
    '.webp';
  const list = HOTSPOTS[scene];
  const weather = weatherOf(now);
  const level = useGame((s) => s.shopLevel);
  const unreadMail = mailbox.filter((m) => !m.read).length;
  const hasReadyCrop = garden.plots.some((p) => p && plotRemainingMs(p, now, timeScale) <= 0);
  const hasClover = (cloverPatch?.amount ?? 0) >= 1;
  const gardenReady = hasReadyCrop || hasClover;

  return (
    <div
      ref={stageRef}
      className={`scene-stage orientation-${orientation} life-${scene} light-${timeTintOf(now)} weather-${weather} level-${level}`}
    >
      <img className="life-bleed" src={bg} alt="" />
      <div
        key={bg}
        className="scene-frame"
        style={{
          width: frame.width > 0 ? frame.width : undefined,
          height: frame.height > 0 ? frame.height : undefined,
        }}
      >
        <img className="scene-bg" key={bg} src={bg} alt="" draggable={false} />
        {scene === 'indoor' && (
          <>
            <img className="life-table" src={bg} alt="" />
            {level >= 2 && <img className="life-decor" src="assets/caizong-v1/props/prop_candle.webp" alt="" />}
            {level >= 3 && (
              <img className="life-decor vase" src="assets/caizong-v1/props/prop_blue_flower_vase.webp" alt="" />
            )}
          </>
        )}
        {weather === 'rain' && scene === 'yard' && <div className="life-rain" />}

        <div className="scene-hotspots">
          {frame.width > 0 &&
            list.map((h) => {
              const coord = h[orientation];
              if (!coord || h.kind === 'garden') return null;
              const showMailBadge = scene === 'yard' && h.kind === 'mailbox' && unreadMail > 0;
              const showGardenBadge = scene === 'indoor' && h.kind === 'door' && gardenReady;
              return (
                <button
                  key={h.kind}
                  type="button"
                  className={`scene-hotspot hotspot-${h.kind}${showMailBadge || showGardenBadge ? ' has-cue' : ''}`}
                  style={{ left: `${coord.x * 100}%`, top: `${coord.y * 100}%` }}
                  onClick={() => onHotspot(h.kind, h.label)}
                  aria-label={h.label}
                  title={h.label}
                >
                  <span className="life-tip">{h.kind === 'pack' && isAway ? '查看旅途' : h.label}</span>
                  {showMailBadge && (
                    <span className="hotspot-cue is-mail" aria-hidden="true">
                      <img src="assets/caizong-v1/ui/small_envelope.webp" alt="" draggable={false} />
                    </span>
                  )}
                  {showGardenBadge && (
                    <span className="hotspot-cue is-garden" aria-hidden="true">
                      ✦
                    </span>
                  )}
                </button>
              );
            })}
        </div>

        {children?.(orientation)}
      </div>
    </div>
  );
});
