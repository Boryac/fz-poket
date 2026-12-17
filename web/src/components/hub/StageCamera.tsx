import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { STAGE_CAM_DIST, anchorToWorld, type HubAnchor } from '@/data/hub';

export interface StagePinDef {
  id: string;
  position: [number, number, number];
}

export interface ProjectedPin {
  id: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface StageCameraProps {
  revealRef: { current: number };
  plateW: number;
  plateH: number;
  focusAnchor: HubAnchor | null;
  pins: StagePinDef[];
  onProject: (pins: ProjectedPin[]) => void;
  coarsePointer: boolean;
}

/**
 * 单控制器相机：hero 机位 + 焦点缓推 + 桌面指针视差 + 呼吸；同时每帧把 3D 锚点
 * 投影成屏幕像素，直接交给 DOM 热点层写 transform（不经过 React 每帧 setState）。
 */
export function StageCamera({
  revealRef,
  plateW,
  plateH,
  focusAnchor,
  pins,
  onProject,
  coarsePointer,
}: StageCameraProps) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);

  const pointerRef = useRef({ x: 0, y: 0 });
  const lookRef = useRef(new THREE.Vector3(0, 0, 0));
  const tmpRef = useRef(new THREE.Vector3());
  const projectedRef = useRef<ProjectedPin[]>([]);
  const initialisedRef = useRef(false);

  useEffect(() => {
    if (initialisedRef.current) return;
    initialisedRef.current = true;
    camera.position.set(0, 0.15, STAGE_CAM_DIST);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }, [camera]);

  useEffect(() => {
    if (coarsePointer) {
      pointerRef.current.x = 0;
      pointerRef.current.y = 0;
      return;
    }
    const onMove = (event: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      pointerRef.current.x = Math.max(-1, Math.min(1, (event.clientX / w) * 2 - 1));
      pointerRef.current.y = Math.max(-1, Math.min(1, (event.clientY / h) * 2 - 1));
    };
    const onLeave = () => {
      pointerRef.current.x = 0;
      pointerRef.current.y = 0;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('blur', onLeave);
    };
  }, [coarsePointer]);

  const focusWorld = useMemo(() => {
    if (!focusAnchor) return null;
    const [x, y] = anchorToWorld(focusAnchor, plateW, plateH);
    return {
      x: Math.max(-plateW * 0.26, Math.min(plateW * 0.26, x)),
      y: Math.max(-plateH * 0.26, Math.min(plateH * 0.26, y)),
    };
  }, [focusAnchor, plateW, plateH]);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.elapsedTime;
    const px = pointerRef.current.x;
    const py = pointerRef.current.y;

    let targetX = px * 0.45 + Math.sin(t * 0.13) * 0.06;
    let targetY = 0.15 - py * 0.22 + Math.sin(t * 0.1) * 0.04;
    let targetZ = STAGE_CAM_DIST;
    let lookX = px * 0.12;
    let lookY = -py * 0.06;
    let lookZ = 0;

    if (focusWorld) {
      targetX = focusWorld.x * 0.16 + px * 0.24;
      targetY = focusWorld.y * 0.16 + 0.15 - py * 0.12;
      targetZ = STAGE_CAM_DIST - 1.15;
      lookX = focusWorld.x * 0.42;
      lookY = focusWorld.y * 0.42;
      lookZ = 0;
    }

    const k = 1 - Math.exp(-dt * 4.2);
    camera.position.x += (targetX - camera.position.x) * k;
    camera.position.y += (targetY - camera.position.y) * k;
    camera.position.z += (targetZ - camera.position.z) * k;
    lookRef.current.x += (lookX - lookRef.current.x) * k;
    lookRef.current.y += (lookY - lookRef.current.y) * k;
    lookRef.current.z += (lookZ - lookRef.current.z) * k;
    if (!focusWorld && revealRef.current < 1) {
      camera.position.z = STAGE_CAM_DIST + 0.24 * (1 - revealRef.current);
    }
    camera.lookAt(lookRef.current);
    camera.updateMatrixWorld();

    // 投影所有热点/灯笼锚点到屏幕像素
    const out = projectedRef.current;
    const tmp = tmpRef.current;
    for (let i = 0; i < pins.length; i += 1) {
      const pin = pins[i];
      tmp.set(pin.position[0], pin.position[1], pin.position[2]).project(camera);
      const x = (tmp.x * 0.5 + 0.5) * size.width;
      const y = (-tmp.y * 0.5 + 0.5) * size.height;
      const visible =
        tmp.z > -1 &&
        tmp.z < 1 &&
        x > -80 &&
        x < size.width + 80 &&
        y > -80 &&
        y < size.height + 80;
      let entry = out[i];
      if (!entry) {
        entry = { id: pin.id, x, y, visible };
        out[i] = entry;
      } else {
        entry.id = pin.id;
        entry.x = x;
        entry.y = y;
        entry.visible = visible;
      }
    }
    if (out.length > pins.length) out.length = pins.length;
    onProject(out);
  });

  return null;
}
