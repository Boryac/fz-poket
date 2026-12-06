import { useEffect } from 'react';

const GLOW_CLASS = 'story-glow';

/**
 * 对 [data-story-anchor="<key>"] 的元素加一次性外发光。
 * 锚点不存在时静默跳过——不依赖任何组件结构，改页面不会让引导崩。
 */
export function useStoryGlow(anchor: string | undefined): void {
  useEffect(() => {
    if (!anchor || typeof document === 'undefined') return;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-story-anchor="${anchor}"]`));
    if (nodes.length === 0) return;
    nodes.forEach((node) => node.classList.add(GLOW_CLASS));
    return () => {
      nodes.forEach((node) => node.classList.remove(GLOW_CLASS));
    };
  }, [anchor]);
}
