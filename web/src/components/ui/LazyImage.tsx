import { useEffect, useRef, useState, type ImgHTMLAttributes, type RefObject } from 'react';

interface Props extends ImgHTMLAttributes<HTMLImageElement> {
  /** 滚动容器；缺省按视口。 */
  root?: RefObject<Element | null>;
  /** 离可视区多远就开始加载。 */
  margin?: string;
}

/**
 * 接近可视区才挂载 <img>。原生 loading="lazy" 的预载距离很大，长列表首屏外的
 * 几十张缩略图仍会全量下载；图鉴这类列表用它只加载看得见的几张。
 * 父元素需自带固定宽高比，加载前后布局不变。
 */
export function LazyImage({ root, margin = '640px', ...img }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { root: root?.current ?? null, rootMargin: `${margin} 0px ${margin} 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [root, margin, inView]);

  return (
    <div ref={ref} className="h-full w-full">
      {inView && <img {...img} />}
    </div>
  );
}
