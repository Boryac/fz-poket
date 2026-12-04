import type { ReactNode } from 'react';
import { CloseIcon } from './Icons';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  wide?: boolean;
}

/** 底部抽屉：手机框内绝对定位，带遮罩与滑入动画。 */
export function Sheet({ open, onClose, title, children, wide }: SheetProps) {
  if (!open) return null;
  return (
    <div className="sheet-mask" onPointerDown={onClose} role="presentation">
      <div
        className={`sheet ${wide ? 'sheet-wide' : ''}`}
        role="dialog"
        aria-label={title}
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
