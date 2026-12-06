// PackTearSVG.tsx — openpack 撕包（SVG 描路径）React 挂载层。
// 原版逻辑在 vendor/openpack/pack.ts（移植自 openpack src/pack.js），本组件只负责
// 创建容器、arming、稀有度 tell、以及 onOpen → 揭示回调。
import { useEffect, useRef } from 'react';
import '@/styles/pack.css';
import { createPack } from '@/vendor/openpack/pack';
import { getCard } from '@/data/cards';
import { PACKS } from '@/data/packs';
import type { PackInstance, Rarity } from '@/types';

const TIER: Record<Rarity, number> = { N: 0, R: 1, SR: 4, SSR: 6, UR: 8 };

interface Props {
  pack: PackInstance | undefined;
  onCommitted: () => void;
  onGrab?: () => void;
  /** pack art 载入并完成 viewBox 适配后触发；宿主据此再显示卡背衬底。 */
  onReady?: () => void;
}

export function PackTearSVG({ pack, onCommitted, onGrab, onReady }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef({ onCommitted, onGrab, onReady });
  cb.current = { onCommitted, onGrab, onReady };

  const packKey = pack ? `${pack.id}:${pack.packType}` : 'none';

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tier = pack
      ? Math.max(0, ...pack.cardIds.map((id) => TIER[getCard(id)?.rarity ?? 'N']))
      : 0;

    let cancelled = false;
    let imageReady = false;
    let armedOnce = false;
    let api: ReturnType<typeof createPack> | null = null;

    const maybeArm = () => {
      if (cancelled || !imageReady || !api || armedOnce) return;
      armedOnce = true;
      api.setArmed(true);
      cb.current.onReady?.();
    };

    api = createPack({
      mountEl: el,
      packImg: pack ? PACKS[pack.packType].artUrl.replace(/\.webp$/, '-alpha.webp') : undefined,
      onOpen: () => {
        document.body.classList.remove('revealing');
        cb.current.onCommitted();
      },
      onGrab: () => cb.current.onGrab?.(),
      onReady: () => {
        imageReady = true;
        maybeArm();
      },
    });
    api.setTell(tier);
    maybeArm();

    return () => {
      cancelled = true;
      api?.setArmed(false);
      api?.destroy?.();
      document.body.classList.remove('revealing');
      el.innerHTML = '';
    };
  }, [packKey]);

  return <div id="pack-stage" ref={ref} />;
}