import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  HUB_STAGE_ACT1,
  PLATE_LANTERN_Z,
  PLATE_DEPTH_AMP,
  STAGE_CAM_DIST,
  STAGE_CAM_FOV,
  anchorFor,
  anchorToWorld,
  computeStageLayout,
  type HubOrientation,
} from '@/data/hub';
import { useHubStore } from '@/stores/useHubStore';
import { StageCamera, type ProjectedPin, type StagePinDef } from './StageCamera';
import { StagePlate } from './StagePlate';
import { StageProps } from './StageProps';

export interface StageCanvasProps {
  orientation: HubOrientation;
  quality: 'high' | 'medium';
  running: boolean;
  coarsePointer: boolean;
  onSceneReady: () => void;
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

function useStageTextures(artUrl: string, depthUrl: string) {
  const [textures, setTextures] = useState<{ plate: THREE.Texture; depth: THREE.Texture } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let localPlate: THREE.Texture | null = null;
    let localDepth: THREE.Texture | null = null;
    let settled = 0;
    const loader = new THREE.TextureLoader();
    setTextures(null);

    const finish = () => {
      settled += 1;
      if (settled < 2) return;
      if (cancelled) {
        localPlate?.dispose();
        localDepth?.dispose();
        return;
      }
      if (!localPlate) {
        const data = new Uint8Array([239, 227, 207, 255]);
        const fallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
        fallback.colorSpace = THREE.SRGBColorSpace;
        fallback.needsUpdate = true;
        localPlate = fallback;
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
      setTextures({ plate: localPlate, depth: localDepth });
    };

    loader.load(artUrl, (tex) => { localPlate = tex; finish(); }, undefined, () => finish());
    loader.load(depthUrl, (tex) => { localDepth = tex; finish(); }, undefined, () => finish());

    return () => {
      cancelled = true;
      localPlate?.dispose();
      localDepth?.dispose();
    };
  }, [artUrl, depthUrl]);
  return textures;
}

interface StageSceneProps {
  orientation: HubOrientation;
  quality: 'high' | 'medium';
  coarsePointer: boolean;
  onSceneReady: () => void;
  onProject: (pins: ProjectedPin[]) => void;
}

function StageScene({ orientation, quality, coarsePointer, onSceneReady, onProject }: StageSceneProps) {
  const size = useThree((s) => s.size);
  const pixelRatio = useThree((s) => s.viewport.dpr);
  const stage = HUB_STAGE_ACT1;
  const textures = useStageTextures(stage.art[orientation], stage.depth[orientation]);
  const { plateW, plateH } = useMemo(
    () => computeStageLayout(size.width / Math.max(1, size.height), orientation),
    [size.width, size.height, orientation],
  );

  const focusNodeId = useHubStore((s) => s.focusNodeId);
  const revealSeq = useHubStore((s) => s.revealSeq);
  const introSeen = useHubStore((s) => s.revealDone);
  const finishReveal = useHubStore((s) => s.finishReveal);

  // High 档后处理按需加载：Medium（移动默认）不下载 postprocessing chunk。
  const [Post, setPost] = useState<ComponentType | null>(null);
  useEffect(() => {
    if (quality !== 'high' || !textures) return;
    let alive = true;
    import('./StagePost')
      .then((mod) => {
        if (alive) setPost(() => mod.StagePost);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [quality, textures]);

  const revealRef = useRef(introSeen ? 1 : 0);
  const revealStartRef = useRef<number | null>(null);
  const revealActiveRef = useRef(!introSeen);
  const lastRevealSeqRef = useRef(revealSeq);

  useEffect(() => {
    if (introSeen) {
      revealRef.current = 1;
      revealActiveRef.current = false;
    } else if (revealSeq !== lastRevealSeqRef.current) {
      lastRevealSeqRef.current = revealSeq;
      revealRef.current = 0;
      revealStartRef.current = null;
      revealActiveRef.current = true;
    }
  }, [revealSeq, introSeen]);

  useEffect(() => {
    if (textures) onSceneReady();
  }, [textures, onSceneReady]);

  useFrame(({ clock }) => {
    if (!textures || !revealActiveRef.current) return;
    if (revealStartRef.current == null) revealStartRef.current = clock.elapsedTime;
    const elapsed = clock.elapsedTime - revealStartRef.current;
    const progress = Math.min(1, Math.max(0, elapsed / 1.35));
    const eased = 1 - Math.pow(1 - progress, 3);
    revealRef.current = progress >= 1 ? 1 : eased;
    if (progress >= 1) {
      revealActiveRef.current = false;
      revealRef.current = 1;
      finishReveal();
    }
  }, -1);

  const focusAnchor = useMemo(() => {
    if (!focusNodeId) return null;
    const hotspot = stage.hotspots.find((h) => h.id === focusNodeId);
    return hotspot ? anchorFor(hotspot.anchor, orientation) : null;
  }, [focusNodeId, orientation]);

  const heights = useMemo(() => {
    const depth = textures?.depth;
    if (!depth || depth instanceof THREE.DataTexture) return [];
    const image = depth.image as HTMLImageElement;
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    return stage.hotspots.map(({ anchor }) => {
      const { u, v } = anchorFor(anchor, orientation);
      ctx.drawImage(image, u * image.width - 0.5, v * image.height - 0.5, 1, 1, 0, 0, 1, 1);
      return (ctx.getImageData(0, 0, 1, 1).data[0] / 255 - 0.5) * PLATE_DEPTH_AMP;
    });
  }, [textures, orientation, stage]);

  const pins: StagePinDef[] = useMemo(() => {
    const list: StagePinDef[] = [];
    for (const [index, hotspot] of stage.hotspots.entries()) {
      const [x, y] = anchorToWorld(anchorFor(hotspot.anchor, orientation), plateW, plateH);
      list.push({ id: hotspot.id, position: [x, y, heights[index] ?? 0] });
    }
    for (const lantern of stage.lanterns) {
      const [x, y] = anchorToWorld(anchorFor(lantern.anchor, orientation), plateW, plateH);
      list.push({ id: lantern.id, position: [x, y, PLATE_LANTERN_Z] });
    }
    return list;
  }, [orientation, plateW, plateH, heights, stage]);

  return (
    <>
      <ambientLight intensity={0.95} color="#ffe8cf" />
      <directionalLight position={[5, 7, 9]} intensity={1.15} color="#ffd6a4" />
      {textures && (
        <StagePlate
          plateTexture={textures.plate}
          depthTexture={textures.depth}
          plateW={plateW}
          plateH={plateH}
          orientation={orientation}
          palette={stage.palette}
          revealRef={revealRef}
          quality={quality}
        />
      )}
      <StageProps
        orientation={orientation}
        plateW={plateW}
        plateH={plateH}
        quality={quality}
        pixelRatio={pixelRatio}
      />
      <StageCamera
        revealRef={revealRef}
        plateW={plateW}
        plateH={plateH}
        focusAnchor={focusAnchor}
        pins={pins}
        onProject={onProject}
        coarsePointer={coarsePointer}
      />
      {quality === 'high' && Post && <Post />}
    </>
  );
}

export function StageCanvas({
  orientation,
  quality,
  running,
  coarsePointer,
  onSceneReady,
  onContextLost,
  onProject,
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
      frameloop={running ? 'always' : 'never'}
      dpr={dpr}
      gl={{
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
        toneMapping: THREE.NoToneMapping,
        outputColorSpace: THREE.SRGBColorSpace,
      }}
      camera={{ fov: STAGE_CAM_FOV, near: 0.1, far: 60, position: [0, 0.15, STAGE_CAM_DIST] }}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      onCreated={handleCreated}
      fallback={null}
    >
      <StageScene
        orientation={orientation}
        quality={quality}
        coarsePointer={coarsePointer}
        onSceneReady={onSceneReady}
        onProject={onProject}
      />
    </Canvas>
  );
}
