import { useState, type ReactNode } from 'react';
import { motion, useDragControls } from 'framer-motion';

export type SheetSnap = 'peek' | 'half' | 'full';

const PEEK_PX = 112;

export function sheetHeightFor(snap: SheetSnap, viewportHeight: number): number {
  if (snap === 'peek') return PEEK_PX;
  if (snap === 'half') return Math.max(360, Math.round(viewportHeight * 0.62));
  return Math.min(viewportHeight - 56, Math.round(viewportHeight * 0.9));
}

interface Props {
  snap: SheetSnap;
  viewportHeight: number;
  desktop: boolean;
  fenceActive?: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  onSnapChange: (snap: SheetSnap) => void;
}

export function MapSheet({ snap, viewportHeight, desktop, fenceActive = false, header, footer, children, onSnapChange }: Props) {
  const targetHeight = sheetHeightFor(snap, viewportHeight);
  const controls = useDragControls();
  const [dragging, setDragging] = useState(false);

  if (desktop) {
    return (
      <aside
        data-fence-active={fenceActive ? 'true' : 'false'}
        data-story-anchor="map.sheet"
        className="relative z-20 flex h-full min-h-0 w-full flex-col border-l bg-[var(--surface-0)]"
        style={{
          borderLeftColor: fenceActive ? 'rgba(214,104,24,0.55)' : 'var(--line-200)',
          boxShadow: fenceActive ? 'inset 8px 0 24px rgba(214,104,24,0.06)' : undefined,
        }}
      >
        {header && (
          <div className="shrink-0 border-b border-[var(--line-200)] px-6 pb-4 pt-5">
            {header}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6 pt-5">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-[var(--line-200)] bg-[var(--surface-0)] px-6 pb-4 pt-3">
            {footer}
          </div>
        )}
      </aside>
    );
  }

  return (
    <motion.section
      data-fence-active={fenceActive ? 'true' : 'false'}
      data-story-anchor="map.sheet"
      className="absolute inset-x-0 bottom-0 z-20 flex flex-col overflow-hidden rounded-t-[26px] bg-[var(--surface-0)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)]"
      style={{
        height: targetHeight,
        borderTop: fenceActive ? '2px solid rgba(214,104,24,0.55)' : undefined,
        boxShadow: fenceActive ? '0 -8px 28px rgba(214,104,24,0.14)' : undefined,
      }}
      animate={{ height: targetHeight }}
      transition={{ type: 'spring', stiffness: 420, damping: 40 }}
      drag="y"
      dragControls={controls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={0.12}
      onDragStart={() => setDragging(true)}
      onDragEnd={(_, info) => {
        setDragging(false);
        const moved = info.offset.y + info.velocity.y * 0.18;
        const next: SheetSnap = moved < -40 ? 'full' : moved > 40 ? (snap === 'full' ? 'half' : 'peek') : snap;
        onSnapChange(next);
      }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label="拖动调整面板高度"
        className="flex shrink-0 cursor-grab touch-none flex-col items-center pb-1 pt-2 active:cursor-grabbing"
        onPointerDown={(event) => controls.start(event)}
        onClick={() => onSnapChange(snap === 'full' ? 'half' : 'full')}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') onSnapChange(snap === 'full' ? 'half' : 'full');
        }}
      >
        <span className="h-1 w-10 rounded-full" style={{ background: 'var(--line-200)' }} />
      </div>
      <div
        className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-28 ${dragging ? 'pointer-events-none' : ''}`}
      >
        {children}
      </div>
    </motion.section>
  );
}