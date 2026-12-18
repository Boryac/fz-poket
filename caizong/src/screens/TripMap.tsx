import { useRef, useState, type PointerEvent } from 'react';
import { DESTINATIONS, POSTCARD_BY_ID } from '../game/data';
import { points, viewBox } from '../game/tripBoard';
import { useGame } from '../game/store';
import { Sheet } from '../components/Sheet';
import type { DestinationDef } from '../game/types';

export function TripMap({ region, progress }: { region?: string; progress: number }) {
  const owned = useGame((s) => s.postcards),
    level = useGame((s) => s.shopLevel);
  const [selected, select] = useState<DestinationDef | null>(null);
  const [view, set] = useState({ x: 0, y: 0, z: 1 });
  const frame = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  function measure() {
    const [a, b] = [...fingers.current.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a, d: 0 };
  }
  function move(e: PointerEvent) {
    const f = fingers.current;
    if (!f.has(e.pointerId)) return;
    const prev = measure(),
      old = f.get(e.pointerId)!;
    if (!moved.current && Math.hypot(old.x - e.clientX, old.y - e.clientY) < 5) return;
    moved.current = true;
    f.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const next = measure(),
      rect = e.currentTarget.getBoundingClientRect();
    set((v) => {
      const scale = prev.d ? Math.max(1, Math.min(3, (v.z * next.d) / prev.d)) : v.z;
      const shift = (p: number, n: number, center: number, offset: number) =>
        n - center - ((p - center - offset) * scale) / v.z;
      return viewBox(
        shift(prev.x, next.x, rect.left + rect.width / 2, v.x),
        shift(prev.y, next.y, rect.top + rect.height / 2, v.y),
        scale,
        rect.width,
        rect.height,
      );
    });
  }
  const [x, y] = points[region ?? ''] ?? [46, 57];
  const route = Math.min(1, progress);
  const midX = 34 + (x - 34) * route;
  const endX = 34 + (x - 34) * (2 * route - route ** 2);
  const endY = 50 * (1 - route) ** 2 + 110 * route * (1 - route) + y * route ** 2;
  return (
    <>
      <div
        className="cz-atlas"
        ref={frame}
        onPointerDown={(e) => {
          if (e.button !== 0 || fingers.current.size >= 2) return;
          moved.current = !!fingers.current.size;
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          (e.target as Element).setPointerCapture(e.pointerId);
        }}
        onPointerMove={move}
        onLostPointerCapture={(e) => fingers.current.delete(e.pointerId)}
        onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
        onPointerUp={(e) => fingers.current.delete(e.pointerId)}
        onClickCapture={(e) => {
          if (moved.current && e.detail) e.stopPropagation();
        }}
      >
        <div className="cz-land" style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.z})` }}>
          <img className="cz-terrain" alt="" draggable={false} src="assets/caizong-v1/backgrounds/atlas.webp" />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path
              d={`M34 50 Q${midX} ${50 + 5 * route} ${endX} ${endY}`}
              fill="none"
              stroke="#b45632"
              strokeWidth=".8"
              strokeDasharray="1 1"
            />
          </svg>
          {DESTINATIONS.map((d) => {
            const [a, b] = points[d.id],
              done = d.postcardIds.find((id) => owned.includes(id));
            return (
              <button
                key={d.id}
                type="button"
                className={done ? 'visited' : d.tier > level ? 'locked' : ''}
                style={{ left: a + '%', top: b + '%' }}
                onClick={() => select(d)}
              >
                {done && (
                  <img className="cz-stamp" src={`assets/postcards/thumbs/${done}.webp`} alt="" draggable={false} />
                )}
                <span>{d.name.slice(0, 2)}</span>
              </button>
            );
          })}
          <img
            className="cz-rover"
            src="assets/caizong-v1/character/caizong_front.webp"
            alt="菜总"
            draggable={false}
            style={{
              left: endX + '%',
              top: endY + '%',
            }}
          />
        </div>
      </div>
      <div className="cz-zoom">
        <small>福州游迹 · 朱印代表收过明信片</small>
        {[1, 1.6, 2.4].map((z) => (
          <button key={z} aria-pressed={view.z === z} onClick={() => set({ x: 0, y: 0, z })}>
            {z}×
          </button>
        ))}
      </div>
      <Sheet open={!!selected} title={selected?.name} onClose={() => select(null)}>
        {selected && (
          <>
            <p>
              {selected.blurb} · {selected.tier > level ? '小屋升至 ' + selected.tier + ' 级可达' : '已在出行范围内'}
            </p>
            {selected.postcardIds
              .filter((id) => owned.includes(id))
              .map((id) => (
                <figure key={id}>
                  <img src={`assets/postcards/${id}.webp`} alt={POSTCARD_BY_ID.get(id)?.title} />
                  <figcaption>{POSTCARD_BY_ID.get(id)?.story}</figcaption>
                </figure>
              ))}
          </>
        )}
      </Sheet>
    </>
  );
}
