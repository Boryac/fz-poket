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

/**
 * 视口居中的弹层：遮罩 position: fixed 覆盖全屏，面板居中。
 * 打开时锁定最近的可滚动祖先（图鉴长列表等），关闭时还原，避免底层内容跟着滚。
 */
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
        <div className="sheet-grab" />
        <div className="sheet-head">
          {title ? <h3 className="sheet-title">{title}</h3> : <span />}
          <button className="icon-btn small" onClick={onClose} aria-label="关闭">
            <CloseIcon size={18} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}
