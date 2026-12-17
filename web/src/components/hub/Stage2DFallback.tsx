import { HUB_STAGE_ACT1, type HubOrientation } from '@/data/hub';

/** Low / WebGL 不可用 / 上下文丢失时的纯 2D 兜底：poster 画心 + CSS 柔光；热点仍按 cover 布局可点。 */
export function Stage2DFallback({ orientation }: { orientation: HubOrientation }) {
  return (
    <div className="hub-2d-fallback">
      <img
        className="hub-poster is-visible"
        src={HUB_STAGE_ACT1.poster[orientation]}
        alt=""
        draggable={false}
      />
      <div className="hub-2d-glow" aria-hidden="true" />
    </div>
  );
}
