// PackScene.tsx — 撕前的 3D 白模悬浮展示（openpack 原架构的 3D 阶段）。
// 不再承担撕开交互：撕开由 PackTearSVG（openpack SVG 描路径）完成；本组件点击即请求交叉溶解。
import { Suspense, useEffect } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { PackInstance } from '@/types';

useGLTF.setDecoderPath('/draco/');

const GLB_URL = '/assets3d/pack-s.glb';

interface Props {
  pack: PackInstance | undefined;
  onStart: () => void;
  onLoadFail?: () => void;
}

function PackModel() {
  const gltf = useGLTF(GLB_URL);
  const scene = (gltf as unknown as { scene?: THREE.Object3D }).scene ?? (gltf as unknown as THREE.Object3D);
  useFrame((state, delta) => {
    if (scene instanceof THREE.Object3D) {
      scene.rotation.y = Math.sin(state.clock.elapsedTime * 0.5) * 0.16;
      void delta;
    }
  });
  return <primitive object={scene} />;
}

export function PackScene({ pack, onStart, onLoadFail }: Props) {
  useEffect(() => {
    if (!onLoadFail) return;
    try {
      const p = useGLTF.preload(GLB_URL) as unknown as Promise<unknown> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => onLoadFail());
    } catch {
      onLoadFail();
    }
  }, [onLoadFail]);

  void pack;

  return (
    <div className="relative h-full w-full cursor-pointer" onClick={onStart} role="button" aria-label="点击开始拆包">
      <Canvas dpr={[1, 2]} gl={{ antialias: true, powerPreference: 'high-performance' }} camera={{ position: [0, 0.1, 0.7], fov: 38 }}>
        <ambientLight intensity={0.9} />
        <directionalLight position={[2, 3, 2]} intensity={1.2} castShadow />
        <Suspense fallback={null}>
          <PackModel />
        </Suspense>
        <OrbitControls enableZoom={false} enablePan={false} minPolarAngle={Math.PI / 3} maxPolarAngle={Math.PI / 2.1} />
      </Canvas>
      <div className="pointer-events-none absolute inset-x-0 bottom-6 text-center text-[11px]" style={{ color: 'var(--ink-500)' }}>
        点击卡包开始拆
      </div>
    </div>
  );
}