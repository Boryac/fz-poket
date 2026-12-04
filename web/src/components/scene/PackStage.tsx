// PackStage.tsx — 开包舞台（SVG 直接撕包，开局不展示 3D 模型）。
// openpack 描路径撕包原生交互；卡背堆叠提前在包后待命，撕开即见。
// 3D GLB 展示层保留在 PackScene.tsx，但不再接入开包首屏（按产品要求移除）。
import { useState } from 'react';
import { PackTearSVG } from '@/components/scene/PackTearSVG';
import * as sfx from '@/vendor/openpack/sfx';
import type { PackInstance } from '@/types';

interface Props {
  pack: PackInstance | undefined;
  onTorn: () => void;
}

export function PackStage({ pack, onTorn }: Props) {
  const [committed, setCommitted] = useState(false);

  return (
    <div
      className="relative h-full w-full"
      onPointerDownCapture={() => {
        void sfx.kickAudio();
      }}
    >
      {/* 撕口后的卡背衬底（openpack: 卡组提前在包后待命，撕开即见） */}
      {!committed && (
        <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
          {[4, 3, 2, 1, 0].map((i) => (
            <img
              key={i}
              src="/assets/cards/card-back.webp"
              alt=""
              aria-hidden
              className="absolute h-[256px] w-[192px] rounded-[12px]"
              style={{
                transform: `translate(${i * 1.5}px, ${i * -2}px) rotate(${i * 0.8}deg)`,
                boxShadow: '0 2px 8px rgba(0,0,0,0.18)',
              }}
              draggable={false}
            />
          ))}
        </div>
      )}
      <div className="absolute inset-0">
        <PackTearSVG
          pack={pack}
          onCommitted={() => {
            setCommitted(true);
            onTorn();
          }}
        />
      </div>
    </div>
  );
}