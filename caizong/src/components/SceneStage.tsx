// 分层场景引擎：远（背景）/ 家具（道具剪影）/ 交互热点 / 前景遮挡 / 时段叠层。
// 舞台按背景图原始比例（9:16 竖 / 16:9 横）精确 contain，所有场景层都放在 frame 内，
// 热点与角色坐标因此始终与背景图对齐；frame 外的留白只显示纸色，不会拉伸画面。
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useGame } from '../game/store';
import { weatherOf } from '../game/calendar';
import { CHARACTER_ANCHOR, HOTSPOTS, type HotspotKind, type SceneName } from '../game/sceneCoords';
import { useScene } from '../game/sceneState';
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

/** 真实时刻 → 时段叠层（不受 timeScale 影响）。 */
function overlayFor(now: number): string {
  const h = new Date(now).getHours();
  if (h >= 5 && h < 9) return OVERLAY_DUSK;
  if (h >= 9 && h < 18) return OVERLAY_DAY;
  return OVERLAY_NIGHT;
}

interface FrameSize {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
}

/** 按舞台实际尺寸计算背景图 contain 后的精确矩形。 */
function measureFrame(width: number, height: number): FrameSize {
  const orientation: FrameSize['orientation'] = width / Math.max(1, height) >= 4 / 3 ? 'landscape' : 'portrait';
  const ratio = orientation === 'landscape' ? 16 / 9 : 9 / 16;
  let w = width;
  let h = w / ratio;
  if (h > height) {
    h = height;
    w = h * ratio;
  }
  return { width: Math.round(w), height: Math.round(h), orientation };
}

interface Props {
  onHotspot: (kind: HotspotKind, label: string) => void;
  /** 点击菜总本体触发的 poke（逗一逗）回调 */
  onPoke?: () => void;
  /** 角色、家具、访客、反应气泡等场景层；统一放进 frame 内 */
  children?: ReactNode;
}

export const SceneStage = memo(function SceneStage({ onHotspot, onPoke, children }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<FrameSize>({ width: 0, height: 0, orientation: 'portrait' });
  const scene = useScene((s) => s.scene);
  const shopLevel = useGame((s) => s.shopLevel);
  const build = useGame((s) => s.build);
  const trip = useGame((s) => s.trip);
  const [now, setNow] = useState(() => Date.now());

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

  useLayoutEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const orientation = frame.orientation;
  const empty = shopLevel === 1 && build <= 0;
  const suffix = empty ? 'Empty' : '';
  const key = `${orientation}${suffix}` as 'portrait' | 'landscape' | 'portraitEmpty' | 'landscapeEmpty';
  const bg = SCENE_BG[scene][key];
  const list = HOTSPOTS[scene];
  const anchor = CHARACTER_ANCHOR[scene][orientation];
  // 素材包只提供竖版 overlay：横屏不叠，避免 9:16 图在 16:9 画面里被压成竖条。
  const overlay = orientation === 'portrait'
    ? weatherOf(now) === 'rain'
      ? OVERLAY_RAIN
      : overlayFor(now)
    : null;

  return (
    <div ref={stageRef} className={`scene-stage orientation-${orientation} scene-empty-${empty ? 1 : 0}`}>
      <div
        className="scene-frame"
        style={{
          width: frame.width > 0 ? frame.width : undefined,
          height: frame.height > 0 ? frame.height : undefined,
          ['--char-x' as string]: `${anchor.x * 100}%`,
          ['--char-y' as string]: `${anchor.y * 100}%`,
        }}
      >
        {/* far */}
        <img className="scene-bg" key={bg} src={bg} alt="" draggable={false} />
        {overlay && <img className="scene-overlay" src={overlay} alt="" draggable={false} />}

        {/* furniture：院子道具剪影，仅院子场景渲染（室内不叠院子素材） */}
        {!empty && scene === 'yard' && (
          <div className="scene-furniture">
            <img className="scene-prop scene-prop-stone-house" src="assets/caizong-v1/props/prop_stone_house.webp" alt="" draggable={false} />
            <img className="scene-prop scene-prop-round-table" src="assets/caizong-v1/props/prop_round_table.webp" alt="" draggable={false} />
            <img className="scene-prop scene-prop-bamboo" src="assets/caizong-v1/props/prop_bamboo_cluster.webp" alt="" draggable={false} />
          </div>
        )}

        {/* 交互热点：frame 测量完成前不渲染（避免首帧塌缩到左上角）；
            横屏美术中不存在的元素（landscape 坐标省略）不渲染 */}
        <div className="scene-hotspots">
          {frame.width > 0 &&
            list.map((h) => {
              const coord = h[orientation];
              if (!coord) return null;
              return (
                <button
                  key={h.kind}
                  className={`scene-hotspot hotspot-${h.kind}`}
                  style={{
                    left: `${coord.x * 100}%`,
                    top: `${coord.y * 100}%`,
                  }}
                  onClick={() => onHotspot(h.kind, h.label)}
                  aria-label={h.label}
                >
                  <span className="scene-hotspot-label">{h.label}</span>
                </button>
              );
            })}
        </div>

        {/* foreground occlusion：院子前景遮挡，仅院子场景渲染 */}
        {!empty && scene === 'yard' && (
          <div className="scene-foreground">
            <img className="scene-prop scene-leaf-left" src="assets/caizong-v1/props/prop_banana_leaf_left.webp" alt="" draggable={false} />
            <img className="scene-prop scene-leaf-right" src="assets/caizong-v1/props/prop_banana_leaf_right.webp" alt="" draggable={false} />
            <img className="scene-prop scene-stones" src="assets/caizong-v1/props/prop_path_stones.webp" alt="" draggable={false} />
          </div>
        )}

        {children}

        {/* 菜总本体命中区：点击触发 poke */}
        {onPoke && (
          <button className="char-hit" onClick={onPoke} aria-label="逗一逗菜总" />
        )}

        {trip && <div className="scene-away-pill">菜总不在家 · {new Date(now).getHours()}点</div>}
      </div>
    </div>
  );
});
