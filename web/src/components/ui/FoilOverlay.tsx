import { useEffect, useState } from 'react';
import type { FoilOverlayProps } from 'card-foil/react';

type FoilModule = typeof import('card-foil/react');

let modulePromise: Promise<FoilModule | null> | null = null;

async function loadFoil(): Promise<FoilModule | null> {
  try {
    if (!modulePromise) {
      modulePromise = import('card-foil/react').catch(() => null);
    }
    return await modulePromise;
  } catch {
    return null;
  }
}

export function FoilOverlay(props: FoilOverlayProps): React.ReactElement {
  const [module, setModule] = useState<FoilModule | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void loadFoil().then((m) => {
      if (!active) return;
      setModule(m);
      if (!m) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (failed || !module) {
    return (
      <span
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{
          background:
            'repeating-linear-gradient(110deg, transparent 0%, rgba(255,200,50,.22) 8%, rgba(100,220,255,.16) 16%, rgba(200,100,255,.14) 24%, transparent 50%)',
          mixBlendMode: 'screen',
        }}
        aria-hidden
      />
    );
  }

  // 必须以 JSX 组件渲染（而非函数调用），否则 card-foil 内部 hooks 会并入本组件 hook 列表，
  // 模块加载前后 hook 数量变化违反 Rules of Hooks 导致崩溃白屏。
  const Foil = module.FoilOverlay;
  return <Foil {...props} />;
}
