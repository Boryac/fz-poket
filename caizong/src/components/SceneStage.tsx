// 全出血手绘场景引擎：纯净背景图 + 环境时段/雨天叠层 + 自然热点（邮筒信封/菜园熟果微标）+ 角色/访客层。
// 舞台按 cover 等比撑满容器，所有场景元素在 .scene-frame 内同坐标系精确对齐，绝不拉伸也无多余白边。
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useGame } from '../game/store';
import { plotRemainingMs, tripRemainingMs } from '../game/logic';
import { weatherOf } from '../game/calendar';
import { HOTSPOTS, type HotspotKind, type SceneName } from '../game/sceneCoords';
import { useScene } from '../game/sceneState';
import { useNow } from '../hooks/useNow';
import '../styles/scene.css';

const SCENE_BG: Record<SceneName, { portrait: string; landscape: string; portraitEmpty: string; landscapeEmpty: string }> = {
  yard: {
    portrait: 'assets/caizong-v1/backgrounds/yard_portrait.webp',
    landscape: 'assets/caizong-v1/backgrounds/yard_landscape.webp',
    portraitEmpty: 'assets/caizong-v1/backgrounds/yard_portrait_empty.webp',
    landscapeEmpty: 'assets/caizong-v1/backgrounds/yard_landscape_empty.webp',
  },
  indoor: {
    portrait: 'assets/caizong-v1/backgrounds/indoor_portrait.webp',
    landscape: 'assets/caizong-v1/backgrounds/indoor_landscape.webp',
    portraitEmpty: 'assets/caizong-v1/backgrounds/indoor_portrait_empty.webp',
    landscapeEmpty: 'assets/caizong-v1/backgrounds/indoor_landscape_empty.webp',
  },
};

const OVERLAY_DAY = 'assets/caizong-v1/backgrounds/overlay_day.webp';
const OVERLAY_DUSK = 'assets/caizong-v1/backgrounds/overlay_dusk.webp';
const OVERLAY_NIGHT = 'assets/caizong-v1/backgrounds/overlay_night.webp';
const OVERLAY_RAIN = 'assets/caizong-v1/backgrounds/overlay_rain.webp';

function overlayFor(now: number): string {
  const h = new Date(now).getHours();
  if (h >= 5 && h < 9) return OVERLAY_DUSK;
  if (h >= 9 && h < 18) return OVERLAY_DAY;
  if (h >= 18 && h < 20) return OVERLAY_DUSK;
  return OVERLAY_NIGHT;
}

export interface FrameSize {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
}

/**
 * 按 cover 等比铺满容器（无四周留白），并使背景图与内部百分比坐标像素级绑定。
 * 极端扁平/细长比下适度约束溢出比例，确保门/邮筒仍在可视区内。
 */
function measureFrame(width: number, height: number): FrameSize {
  const orientation: FrameSize['orientation'] = width / Math.max(1, height) >= 4 / 3 ? 'landscape' : 'portrait';
  const ratio = orientation === 'landscape' ? 16 / 9 : 9 / 16;
  let w = width;
  let h = w / ratio;
  if (h < height) {
    h = height;
    w = h * ratio;
  }
  return { width: Math.round(w), height: Math.round(h), orientation };
}

interface Props {
  onHotspot: (kind: HotspotKind, label: string) => void;
  children?: (orientation: 'portrait' | 'landscape') => ReactNode;
}

export const SceneStage = memo(function SceneStage({ onHotspot, children }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<FrameSize>({ width: 0, height: 0, orientation: 'portrait' });
  const now = useNow();
  const scene = useScene((s) => s.scene);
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
  // 庭院外出时切熄灯+门口行囊图，自然用画面传达“菜总出门了”
  const useEmptyBg = scene === 'yard' && isAway;
  const key = `${orientation}${useEmptyBg ? 'Empty' : ''}` as 'portrait' | 'landscape' | 'portraitEmpty' | 'landscapeEmpty';
  const bg = SCENE_BG[scene][key];
  const list = HOTSPOTS[scene];
  const overlay = orientation === 'portrait'
    ? weatherOf(now) === 'rain'
      ? OVERLAY_RAIN
      : overlayFor(now)
    : null;

  const unreadMail = mailbox.filter((m) => !m.read).length;
  const hasReadyCrop = garden.plots.some((p) => p && plotRemainingMs(p, now, timeScale) <= 0);
  const hasClover = (cloverPatch?.amount ?? 0) >= 1;
  const gardenReady = hasReadyCrop || hasClover;

  return (
    <div ref={stageRef} className={`scene-stage orientation-${orientation}`}>
      <div
        className="scene-frame"
        style={{
          width: frame.width > 0 ? frame.width : undefined,
          height: frame.height > 0 ? frame.height : undefined,
        }}
      >
        <img className="scene-bg" key={bg} src={bg} alt="" draggable={false} />
        {overlay && <img className="scene-overlay" src={overlay} alt="" draggable={false} />}

        <div className="scene-hotspots">
          {frame.width > 0 &&
            list.map((h) => {
              const coord = h[orientation];
              if (!coord) return null;
              const showMailBadge = scene === 'yard' && h.kind === 'mailbox' && unreadMail > 0;
              const showGardenBadge = scene === 'yard' && h.kind === 'garden' && gardenReady;
              return (
                <button
                  key={h.kind}
                  type="button"
                  className={`scene-hotspot hotspot-${h.kind}${showMailBadge || showGardenBadge ? ' has-cue' : ''}`}
                  style={{ left: `${coord.x * 100}%`, top: `${coord.y * 100}%` }}
                  onClick={() => onHotspot(h.kind, h.label)}
                  aria-label={h.label}
                >
                  {showMailBadge && (
                    <span className="hotspot-cue is-mail" aria-hidden="true">
                      <img src="assets/caizong-v1/ui/small_envelope.webp" alt="" draggable={false} />
                    </span>
                  )}
                  {showGardenBadge && (
                    <span className="hotspot-cue is-garden" aria-hidden="true">✦</span>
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
