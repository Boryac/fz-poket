import { useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * 把指针位置写成 0-100 的 --px/--py 和 0-1 的 --hyp，供全息 glare/clearcoat 使用。
 * 直接写 CSS 变量，不触发 React 重渲染，适合在每帧 pointermove 上使用。
 */
export function usePointerHolo<T extends HTMLElement>(): {
  ref: RefObject<T | null>;
  onPointerMove: (event: ReactPointerEvent<T>) => void;
  onPointerLeave: () => void;
} {
  const ref = useRef<T>(null);

  const onPointerMove = useCallback((event: ReactPointerEvent<T>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const nx = x * 2 - 1;
    const ny = y * 2 - 1;
    el.style.setProperty('--px', (x * 100).toFixed(2));
    el.style.setProperty('--py', (y * 100).toFixed(2));
    el.style.setProperty('--hyp', Math.min(1, Math.hypot(nx, ny)).toFixed(3));
  }, []);

  const onPointerLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--px', '50');
    el.style.setProperty('--py', '50');
    el.style.setProperty('--hyp', '0');
  }, []);

  return { ref, onPointerMove, onPointerLeave };
}
