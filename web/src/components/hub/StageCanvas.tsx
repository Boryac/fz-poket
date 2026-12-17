import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Canvas, useFrame, useThree, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { HUB_STAGE_ACT1, computeStageLayout, type HubOrientation } from '@/data/hub';
import { useHubStore } from '@/stores/useHubStore';
import { StageCamera, layout, step, type ProjectedPin } from './StageCamera';
import { StagePlate } from './StagePlate';
import { ParticleField } from './StageProps';
import { Desk, Lantern, Prop, RoundLamp } from './art';
import type { Phase } from './HubExperience';

const Flight = lazy(() => import('./flight').then((m) => ({ default: m.Flight })));
export interface StageCanvasProps {
  orientation: HubOrientation;
  quality: 'high' | 'medium';
  running: boolean;
  phase: Phase;
  table: boolean;
  act: number;
  drag: { current: number };
  pointer: { current: { x: number; y: number } };
  unlocked: number[];
  onFinish: () => void;
  coarsePointer: boolean;
  onSceneReady: (ready: boolean) => void;
  onContextLost: () => void;
  onProject: (pins: ProjectedPin[]) => void;
}

function makeFallbackDepth(): THREE.DataTexture {
  const data = new Uint8Array(4);
  data.fill(128);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RedFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function useStageTextures(artUrl: string, depthUrl: string, fail: () => void) {
  const [textures, setTextures] = useState<{ source: string; plate: THREE.Texture; depth: THREE.Texture } | null>(null);
  useEffect(() => {
    if (!artUrl) {
      setTextures(null);
      return;
    }
    let cancelled = false;
    let localPlate: THREE.Texture | null = null;
    let localDepth: THREE.Texture | null = null;
    let settled = 0;
    const loader = new THREE.TextureLoader();
    setTextures(null);
    const timer = window.setTimeout(() => {
      if (!cancelled) fail();
    }, 12000);

    const finish = () => {
      settled += 1;
      if (settled < 2) return;
      window.clearTimeout(timer);
      if (cancelled) {
        localPlate?.dispose();
        localDepth?.dispose();
        return;
      }
      if (!localPlate) {
        fail();
        return;
      }
      if (!localDepth) localDepth = makeFallbackDepth();
      localPlate.colorSpace = THREE.SRGBColorSpace;
      localPlate.minFilter = THREE.LinearFilter;
      localPlate.magFilter = THREE.LinearFilter;
      localPlate.generateMipmaps = false;
      localDepth.colorSpace = THREE.NoColorSpace;
      localDepth.minFilter = THREE.LinearFilter;
      localDepth.magFilter = THREE.LinearFilter;
      localDepth.generateMipmaps = false;
      setTextures({ source: artUrl, plate: localPlate, depth: localDepth });
    };

    loader.load(
      artUrl,
      (tex) => {
        localPlate = tex;
        finish();
      },
      undefined,
      () => finish(),
    );
    loader.load(
      depthUrl,
      (tex) => {
        localDepth = tex;
        finish();
      },
      undefined,
      () => finish(),
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      localPlate?.dispose();
      localDepth?.dispose();
    };
  }, [artUrl, depthUrl, fail]);
  return textures?.source === artUrl ? textures : null;
}

export function StageCanvas({
  orientation,
  quality,
  running,
  coarsePointer,
  onSceneReady,
  onContextLost,
  onProject,
  ...rest
}: StageCanvasProps) {
  const onLostRef = useRef(onContextLost);
  useEffect(() => {
    onLostRef.current = onContextLost;
  }, [onContextLost]);

  const handleCreated = useCallback(({ gl }: { gl: THREE.WebGLRenderer }) => {
    gl.setClearColor('#120d0a', 1);
    const el = gl.domElement;
    if (!el.dataset.hubLostBound) {
      el.dataset.hubLostBound = '1';
      el.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        onLostRef.current();
      });
    }
  }, []);

  const dpr = useMemo(() => {
    if (quality === 'high') return [1, 1.5] as [number, number];
    const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(1.25, raw);
  }, [quality]);

  return (
    <Canvas
      shadows={quality === 'high' ? 'soft' : false}
      frameloop={running ? 'always' : 'never'}
      dpr={dpr}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
        toneMapping: THREE.NoToneMapping,
        outputColorSpace: THREE.SRGBColorSpace,
      }}
      camera={{ fov: 38, near: 0.1, far: 60, position: [0, 0.15, 6] }}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      onCreated={handleCreated}
      fallback={null}
    >
      <Suspense fallback={null}>
        <StageScene
          {...rest}
          running={running}
          onContextLost={onContextLost}
          orientation={orientation}
          quality={quality}
          coarsePointer={coarsePointer}
          onSceneReady={onSceneReady}
          onProject={onProject}
        />
      </Suspense>
    </Canvas>
  );
}

function StageScene(props: StageCanvasProps) {
  const { phase, quality, onSceneReady, onFinish } = props;
  const [Post, setPost] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (quality !== 'high' || Post) return;
    let active = true;
    import('./StagePost')
      .then((m) => {
        if (active) setPost(() => m.StagePost);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [quality, Post]);
  useEffect(() => {
    if (phase === 'flight') {
      useLoader.preload(THREE.TextureLoader, '/assets/hub/alley.webp');
      ['silk', 'timber', 'covers'].forEach((name) => {
        const img = new Image();
        img.src = '/assets/hub/art/' + name + '.webp';
      });
    }
  }, [phase]);
  const { orientation, act } = props;
  const image = '/assets/story/bg/act' + act + '-bg-' + orientation + '.webp';
  const depth = '/assets/hub/depth/act' + act + '-' + orientation + '-depth.webp';
  const textures = useStageTextures(phase === 'hub' ? '' : image, phase === 'hub' ? '' : depth, props.onContextLost);
  useEffect(() => {
    onSceneReady(phase !== 'read' || !!textures);
  }, [onSceneReady, phase, textures]);
  return (
    <>
      {phase === 'flight' ? <Flight onFinish={onFinish} /> : <SetScene {...props} textures={textures} />}
      {quality === 'high' && Post && <Post />}
    </>
  );
}

// Keep the alley behind the moving camera, with only a small shift for the distant walls.
function AlleyBackdrop({ waiting }: { waiting: boolean }) {
  const image = useLoader(THREE.TextureLoader, '/assets/hub/alley.webp');
  image.colorSpace = THREE.SRGBColorSpace;
  const mesh = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>(null);
  useFrame(({ camera }, dt) => {
    const cam = camera as THREE.PerspectiveCamera;
    const m = mesh.current!;
    const height = 2 * 19 * Math.tan((cam.fov * Math.PI) / 360) * 1.08;
    const width = height * Math.max(cam.aspect, 16 / 9);
    m.quaternion.copy(cam.quaternion);
    m.position.copy(cam.position);
    m.translateZ(-19);
    m.translateX(-cam.position.x * 0.18 - (cam.aspect < 1 ? width * 0.16 : 0));
    m.translateY((cam.position.y - 1) * -0.1);
    m.scale.set(width, (width * 9) / 16, 1);
    m.material.color.setScalar(THREE.MathUtils.damp(m.material.color.r, waiting ? 0.14 : 0.72, 4, dt));
  });
  return (
    <mesh ref={mesh}>
      <planeGeometry />
      <meshBasicMaterial map={image} color={waiting ? '#696969' : '#dddddd'} />
    </mesh>
  );
}

const palettes = ['#eed6b8', '#f3deb8', '#b1c7ae', '#263650', '#c99678'].map((haze, i) => ({
  ...HUB_STAGE_ACT1.palette,
  haze,
  tint: i === 3 ? '#c3d5ff' : '#ffe9d4',
}));
const propKinds = ['packs', 'collection', 'divination'] as const;
const sceneKinds = ['packs', 'packs', 'can', 'ink', 'tea'] as const;
function SetScene(props: StageCanvasProps & { textures: ReturnType<typeof useStageTextures> }) {
  const { textures } = props;
  const { act, phase, quality, orientation, unlocked } = props;
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  const placement = useMemo(() => layout(aspect), [aspect]);
  const { phone, y, scale, lamps } = placement;
  const angle = useRef(-(act - 1) * step);
  const reveal = useRef(phase === 'read' ? 1 : 0);
  const lit = useHubStore((s) => s.lanternsLit);
  const read = phase === 'read';
  const waiting = phase === 'light';
  const { plateW, plateH } = computeStageLayout(aspect, orientation);
  const overlay = useRef<THREE.Group>(null);
  const prop = useRef<THREE.Group>(null);
  const warmth = useRef<THREE.PointLight>(null);
  const titleTime = useRef(0);
  const arrival = useRef(waiting ? 1 : 0);
  useFrame(({ camera, clock }, delta) => {
    if (warmth.current)
      warmth.current.intensity = THREE.MathUtils.damp(warmth.current.intensity, waiting ? 0.05 : 4.6, 4, delta);
    if (overlay.current) {
      const cam = camera as THREE.PerspectiveCamera;
      const g = overlay.current;
      g.position.copy(cam.position);
      g.quaternion.copy(cam.quaternion);
      g.translateZ(-18);
      g.scale.setScalar(Math.tan((cam.fov * Math.PI) / 360) / Math.tan((28 * Math.PI) / 360));
      if (waiting) {
        arrival.current = Math.max(0, arrival.current - delta * 1.1);
        reveal.current = arrival.current;
      }
    }
    if (!read) titleTime.current = 0;
    if (prop.current) {
      titleTime.current += Math.min(delta, 0.1);
      const t = titleTime.current;
      const k = THREE.MathUtils.smootherstep(t, 0, 1.4);
      const x = -0.366 * aspect * 7.88;
      if (act === 1) {
        prop.current.position.set(x, 1.67 + (1 - k) * 2.8, 2.2);
        prop.current.rotation.set(0.05, -0.24 + 0.4 * (1 - k), 0.033 * Math.sin(clock.elapsedTime));
      } else {
        prop.current.position.set(x - (1 - k) * 2.5, phone ? -2.12 : -1.64, 2.2);
        prop.current.rotation.set(0.4, 0.23, 0);
      }
    }
  }, -1);
  return (
    <>
      <StageCamera {...props} angle={angle} placement={placement} prepared={!!textures} reveal={reveal} />
      <hemisphereLight args={['#ffeee1', '#7c6380', waiting ? 0.54 : 1.08]} />
      <directionalLight
        position={[-4, 5, -1.7]}
        intensity={waiting ? 0.32 : 1.85}
        color="#ffcf8c"
        castShadow={!read && quality === 'high'}
        shadow-mapSize={[1024, 1024]}
        shadow-normalBias={0.012}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
      />
      <directionalLight position={[-2, 3, -4]} intensity={0.94} color="#bad9ff" />
      {!read && (
        <>
          <AlleyBackdrop waiting={waiting} />
          <pointLight
            ref={warmth}
            position={[0, -0.86, 0.52]}
            color="#ffc06a"
            intensity={waiting ? 0.05 : 4.6}
            distance={6}
          />
          <mesh position={[0, 2.33, 0]}>
            <cylinderGeometry args={[0.015, 0.015, 2.3, 8]} />
            <meshStandardMaterial color="#b67e3a" />
          </mesh>
          <Lantern angle={angle} lit={!waiting} unlocked={unlocked} />
          <group position={[0, y, 0.64]}>
            <Desk width={phone ? 4.4 : Math.max(6, aspect * 3.6)} depth={2.65} />
          </group>
          {placement.props.map((p, i) => (
            <group key={i} position={p} scale={scale} rotation-y={[0.16, -0.14, 0.14][i]}>
              <Prop kind={propKinds[i]} />
            </group>
          ))}
          {lamps.map((p, i) => (
            <group key={i} position={p} scale={phone ? 1.25 : 1.02}>
              <mesh position-y={1.94}>
                <cylinderGeometry args={[0.008, 0.008, 3.6, 6]} />
                <meshBasicMaterial color="#532c20" />
              </mesh>
              <RoundLamp lit={lit.includes('lantern-' + (i + 1))} />
            </group>
          ))}
        </>
      )}
      {textures && phase !== 'hub' && (
        <group key={read ? 'story' : 'transition'} ref={read ? undefined : overlay}>
          <StagePlate
            plateTexture={textures.plate}
            depthTexture={textures.depth}
            plateW={plateW}
            plateH={plateH}
            orientation={orientation}
            palette={palettes[act - 1]}
            revealRef={reveal}
            quality={quality}
            foreground={!read}
          />
        </group>
      )}
      {read && (
        <group key={act} ref={prop} scale={phone ? 0.84 : 1.63}>
          {act === 1 ? (
            <group scale={0.39}>
              <mesh position-y={5.1}>
                <cylinderGeometry args={[0.018, 0.018, 8, 8]} />
                <meshStandardMaterial color="#874523" />
              </mesh>
              <Lantern angle={angle} unlocked={unlocked} lit />
            </group>
          ) : (
            <>
              <group position-x={-0.48}>
                <Desk width={2.46} depth={1.54} />
              </group>
              <Prop kind={sceneKinds[act - 1]} />
            </>
          )}
        </group>
      )}
      <ParticleField
        plateW={read ? plateW : 7}
        plateH={read ? plateH : 4}
        count={quality === 'high' ? 92 : 36}
        pixelRatio={1}
      />
    </>
  );
}
