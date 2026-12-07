import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { CloseIcon } from './Icons';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  wide?: boolean;
}

/** 手绘木框居中弹层：遮罩锁定下层滚动，去掉工业风 grab bar。 */
export function Sheet({ open, onClose, title, children, wide }: SheetProps) {
  const maskRef = useRef<HTMLDivElement | null>(null);
  const saved = useRef<{ el: Element; prev: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let node: Element | null = maskRef.current?.parentElement ?? null;
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      if (/auto|scroll/.test(cs.overflowY)) {
        saved.current = { el: node, prev: cs.overflowY };
        (node as HTMLElement).style.overflowY = 'hidden';
        break;
      }
      node = node.parentElement;
    }
    return () => {
      const prev = saved.current;
      if (prev) {
        (prev.el as HTMLElement).style.overflowY = prev.prev;
        saved.current = null;
      }
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="sheet-mask" ref={maskRef} onPointerDown={onClose} role="presentation">
      <div
        className={`sheet ${wide ? 'sheet-wide' : ''}`}
        role="dialog"
        aria-label={title}
        aria-modal="true"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          {title ? <h3 className="sheet-title">{title}</h3> : <span />}
          <button type="button" className="wood-close-btn" onClick={onClose} aria-label="关闭">
            <CloseIcon size={16} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
