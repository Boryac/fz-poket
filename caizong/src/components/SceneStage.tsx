// 分层场景引擎：远（背景）/ 家具（道具剪影）/ 交互热点 / 前景遮挡 / 时段叠层。
// 竖屏优先，>=4:3 横屏切换背景与热点表；背景 object-fit: contain 永不拉伸。
import { useEffect, useState } from 'react';
import { useGame } from '../game/store';
import { weatherOf } from '../game/calendar';
import { CHARACTER_ANCHOR, HOTSPOTS, type HotspotKind, type SceneName } from '../game/sceneCoords';
import { useScene } from '../game/sceneState';
import '../styles/scene.css';

const SCENE_BG: Record<SceneName, { portrait: string; landscape: string; portraitEmpty: string; landscapeEmpty: string }> = {
  yard: {
    portrait: 'assets/caizong-v1/backgrounds/yard_portrait.png',
    landscape: 'assets/caizong-v1/backgrounds/yard_landscape.png',
    portraitEmpty: 'assets/caizong-v1/backgrounds/yard_portrait_empty.png',
    landscapeEmpty: 'assets/caizong-v1/backgrounds/yard_landscape_empty.png',
  },
  indoor: {
    portrait: 'assets/caizong-v1/backgrounds/indoor_portrait.png',
    landscape: 'assets/caizong-v1/backgrounds/indoor_landscape.png',
    portraitEmpty: 'assets/caizong-v1/backgrounds/indoor_portrait_empty.png',
    landscapeEmpty: 'assets/caizong-v1/backgrounds/indoor_landscape_empty.png',
  },
};

const OVERLAY_BY_BUCKET = ['assets/caizong-v1/backgrounds/overlay_day.png', 'assets/caizong-v1/backgrounds/overlay_dusk.png', 'assets/caizong-v1/backgrounds/overlay_night.png'];
const OVERLAY_RAIN = 'assets/caizong-v1/backgrounds/overlay_rain.png';

/** 真实时刻 → 时段叠层（不受 timeScale 影响）。 */
function overlayFor(now: number): string {
  const h = new Date(now).getHours();
  if (h >= 5 && h < 9) return OVERLAY_BY_BUCKET[1]; // dusk
  if (h >= 9 || h < 5) {
    if (h >= 18 || h < 22) return OVERLAY_BY_BUCKET[2]; // night
    if (h >= 22 || h < 5) return OVERLAY_BY_BUCKET[2];
    return OVERLAY_BY_BUCKET[0]; // day
  }
  return OVERLAY_BY_BUCKET[0];
}

function useOrientation(): 'portrait' | 'landscape' {
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-aspect-ratio: 4/3)').matches ? 'landscape' : 'portrait',
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-aspect-ratio: 4/3)');
    const onChange = () => setOrientation(mq.matches ? 'landscape' : 'portrait');
    // 视口尺寸变化（桌面 Playwright setViewportSize）也要重新判定方向。
    const onResize = () => setOrientation(mq.matches ? 'landscape' : 'portrait');
    mq.addEventListener('change', onChange);
    window.addEventListener('resize', onResize);
    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return orientation;
}

interface Props {
  onHotspot: (kind: HotspotKind, label: string) => void;
  /** 点击菜总本体触发的 poke（逗一逗）回调 */
  onPoke?: () => void;
}

export function SceneStage({ onHotspot, onPoke }: Props) {
  const orientation = useOrientation();
  const scene = useScene((s) => s.scene);
  const shopLevel = useGame((s) => s.shopLevel);
  const build = useGame((s) => s.build);
  const trip = useGame((s) => s.trip);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const empty = shopLevel === 1 && build <= 0;
  const suffix = empty ? 'Empty' : '';
  const key = `${orientation}${suffix}` as 'portrait' | 'landscape' | 'portraitEmpty' | 'landscapeEmpty';
  const bg = SCENE_BG[scene][key];
  const list = HOTSPOTS[scene];
  const anchor = CHARACTER_ANCHOR[scene][orientation];
  // 素材包只提供竖版 overlay；横屏沿用日间暖色，避免竖版夜景/黄昏被 contain 成中间竖条。
  // 雨天优先于时段（每日天气由 calendar.weatherOf 决定）。
  const overlay = orientation === 'landscape'
    ? OVERLAY_BY_BUCKET[0]
    : weatherOf(now) === 'rain'
      ? OVERLAY_RAIN
      : overlayFor(now);

  return (
    <div
        className={`scene-stage orientation-${orientation} scene-empty-${empty ? 1 : 0}`}
        style={{ ['--char-x' as string]: `${anchor.x * 100}%`, ['--char-y' as string]: `${anchor.y * 100}%` }}
      >
      {/* far */}
      <img className="scene-bg" key={bg} src={bg} alt="" draggable={false} />
      <img className="scene-overlay" src={overlay} alt="" draggable={false} />

      {/* furniture：道具剪影仅当店铺非空时叠加 */}
      {!empty && (
        <div className="scene-furniture">
          <img className="scene-prop scene-prop-stone-house" src="assets/caizong-v1/props/prop_stone_house.png" alt="" draggable={false} />
          <img className="scene-prop scene-prop-round-table" src="assets/caizong-v1/props/prop_round_table.png" alt="" draggable={false} />
          <img className="scene-prop scene-prop-bamboo" src="assets/caizong-v1/props/prop_bamboo_cluster.png" alt="" draggable={false} />
        </div>
      )}

      {/* interactive props / hotspots */}
      <div className="scene-hotspots">
        {list.map((h) => (
          <button
            key={h.kind}
            className={`scene-hotspot hotspot-${h.kind}`}
            style={{
              left: `${h[orientation].x * 100}%`,
              top: `${h[orientation].y * 100}%`,
            }}
            onClick={() => onHotspot(h.kind, h.label)}
            aria-label={h.label}
          >
            <span className="scene-hotspot-label">{h.label}</span>
          </button>
        ))}
      </div>

      {/* foreground occlusion */}
      {!empty && (
        <div className="scene-foreground">
          <img className="scene-prop scene-leaf-left" src="assets/caizong-v1/props/prop_banana_leaf_left.png" alt="" draggable={false} />
          <img className="scene-prop scene-leaf-right" src="assets/caizong-v1/props/prop_banana_leaf_right.png" alt="" draggable={false} />
          <img className="scene-prop scene-stones" src="assets/caizong-v1/props/prop_path_stones.png" alt="" draggable={false} />
        </div>
      )}

      {/* 菜总本体命中区：点击触发 poke */}
      {onPoke && (
        <button className="char-hit" onClick={onPoke} aria-label="逗一逗菜总" />
      )}

      {trip && <div className="scene-away-pill">菜总不在家 · {new Date(now).getHours()}点</div>}
    </div>
  );
}
