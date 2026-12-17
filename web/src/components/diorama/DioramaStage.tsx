import { Canvas } from '@react-three/fiber';
import { useDioramaStore } from '@/stores/useDioramaStore';
import { CameraAndLightRig } from './CameraAndLightRig';
import { DioramaBase } from './DioramaBase';
import { FuzhouDiorama } from './FuzhouDiorama';
import { DioramaEffects } from './DioramaEffects';
import { IntroOverlay } from './IntroOverlay';

export function DioramaStage() {
  const mode = useDioramaStore((s) => s.mode);
  const quality = useDioramaStore((s) => s.quality);

  const isBackground = mode === 'background';

  return (
    <div
      className={`fixed inset-0 z-0 ${isBackground ? 'pointer-events-none' : ''}`}
      aria-hidden={isBackground}
    >
      <Canvas
        shadows
        dpr={quality === 'medium' ? 1 : [1, 1.5]}
        frameloop={isBackground ? 'demand' : 'always'}
        camera={{ position: [10.5, 9.4, 10.5], fov: 45, near: 0.1, far: 100 }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        style={{ width: '100%', height: '100%' }}
      >
        <CameraAndLightRig />
        <DioramaBase />
        <FuzhouDiorama />
        <DioramaEffects />
      </Canvas>

      {isBackground && (
        <div
          className="fixed inset-0 pointer-events-none transition-opacity duration-500"
          style={{
            backgroundColor: 'rgba(10, 12, 16, 0.36)',
            backdropFilter: 'blur(3px)',
            WebkitBackdropFilter: 'blur(3px)',
          }}
        />
      )}

      <IntroOverlay />
    </div>
  );
}
