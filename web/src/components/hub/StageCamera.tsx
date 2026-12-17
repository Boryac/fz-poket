import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as T from 'three';
import { useHubStore } from '@/stores/useHubStore';
import type { StageCanvasProps } from './StageCanvas';

export interface ProjectedPin {
  id: string;
  x: number;
  y: number;
  visible: boolean;
}
export type Point = [number, number, number];
export const step = (Math.PI * 2) / 5;
const ease = T.MathUtils.smootherstep;
const mix = T.MathUtils.lerp;

export function layout(aspect: number) {
  const phone = aspect < 1;
  const space = Math.min(2.05, aspect * 1.16);
  const y = phone ? -2.4 : -1.43;
  const props: Point[] = phone
    ? [
        [-0.65, y, 0.98],
        [0, y, -0.04],
        [0.65, y, 0.98],
      ]
    : [
        [-space, y, 1.16],
        [-0.45, y, 1.04],
        [space * 0.85, y, 1.13],
      ];
  const lamps: Point[] = phone
    ? [
        [-1.09, 1.79, -0.9],
        [0.47, 2.1, -1],
        [1.16, 1.62, -0.9],
      ]
    : [
        [1.97 * aspect, 0.29, -1.2],
        [1.92 * aspect, -0.24, -2.35],
        [1.91 * aspect, -0.73, -3.5],
      ];
  return { props, lamps, y, phone, scale: phone ? 0.89 : Math.min(1.26, aspect * 0.7) };
}
export type SetLayout = ReturnType<typeof layout>;

interface RigProps extends StageCanvasProps {
  placement: SetLayout;
  angle: { current: number };
  reveal: { current: number };
  prepared: boolean;
}

export function StageCamera({
  phase,
  table,
  act,
  drag,
  pointer,
  onProject,
  angle,
  reveal,
  placement,
  prepared,
  onFinish,
  coarsePointer,
}: RigProps) {
  const camera = useThree((s) => s.camera) as T.PerspectiveCamera;
  const focus = useHubStore((s) => s.focusNodeId);
  const { phone, props, lamps, y } = placement;
  const timeline = useRef({ phase, elapsed: 0, done: false });
  const rig = useMemo(
    () => ({ eye: new T.Vector3(), aim: new T.Vector3(), look: new T.Vector3(), tmp: new T.Vector3(), fresh: true }),
    [],
  );
  const points = useMemo(
    () =>
      [...props, ...lamps].map((at, i) => ({
        at: new T.Vector3(...at),
        id: ['packs', 'collection', 'divination', 'lantern-1', 'lantern-2', 'lantern-3'][i],
        x: 0,
        y: 0,
        visible: true,
      })),
    [props, lamps],
  );

  useFrame(({ size, clock }, delta) => {
    const dt = Math.min(0.12, delta);
    const cut = timeline.current;
    if (cut.phase !== phase) {
      if (cut.phase === 'read') rig.fresh = true;
      cut.phase = phase;
      cut.elapsed = 0;
      cut.done = false;
    }
    const diff = -(act - 1) * step + drag.current - angle.current;
    const gap = Math.atan2(Math.sin(diff), Math.cos(diff));
    angle.current += gap * (1 - Math.exp(-dt * (drag.current ? 35 : 10)));
    if (phase !== 'enter' || (prepared && Math.abs(gap) < 0.045)) cut.elapsed += dt;
    const t = cut.elapsed;
    const time = clock.elapsedTime;
    const { eye, aim, look, tmp } = rig;
    const aspect = size.width / Math.max(1, size.height);
    const depth = phone ? Math.max(4.8, 3.03 / aspect) : Math.max(5.8, 7.4 / aspect);
    const px = coarsePointer ? 0 : pointer.current.x;
    const py = coarsePointer ? 0 : pointer.current.y;
    eye.set(0.08 * px + 0.036 * Math.sin(time * 0.45), phone ? 0.6 : 1.03, depth);
    aim.set(0.035 * px, (phone ? 0.04 : -0.47) + 0.025 * py, 0);
    let fov = phone ? 47 : 38;
    let snap = rig.fresh;
    if (phase === 'read') {
      fov = 28;
      eye.set(0.38 * Math.sin(time * 0.21) + 0.23 * px, 0.17 * Math.cos(time * 0.18) + 0.12 * py, 18);
      aim.set(0.03 * px, 0.025 * py, 0);
      reveal.current = 1;
      snap = true;
    } else if (phase === 'enter') {
      const p = ease(t, 0.16, 1.8);
      eye.set(mix(0, 0.1 * Math.sin(p * Math.PI), p), mix(phone ? 0.6 : 1.03, 0, p), mix(depth, 1.1, p));
      aim.set(0, mix(phone ? 0.04 : -0.47, 0, p), 0);
      reveal.current = ease(t, 1.13, 1.87);
      if (t >= 1.9 && !cut.done) {
        cut.done = true;
        onFinish();
      }
    } else if (phase === 'light') {
      const p = ease(t, 0, 1.4);
      eye.set(0.48 * (1 - p), mix(-0.78, 0.5, p), depth + 0.8 * (1 - p));
      aim.set(0, -0.14, 0);
    } else if (focus) {
      const at = points.find((v) => v.id === focus)?.at;
      if (at) {
        eye.set(at.x + 0.14, y + 1.86, at.z + 1.86);
        aim.set(at.x + (phone ? 0 : 0.47), y + 0.08, at.z + (phone ? 0.5 : 0));
        fov = phone ? 55 : 38;
      }
    } else if (phone && table) {
      eye.set(0, y + 3.09, 3.24);
      aim.set(0, y, 0.43);
      fov = (2 * Math.atan(1.38 / (aspect * eye.distanceTo(aim))) * 180) / Math.PI;
    }
    const k = snap ? 1 : 1 - Math.exp(-dt * (phase === 'enter' ? 16 : 6.7));
    camera.position.lerp(eye, k);
    camera.fov = mix(camera.fov, fov, k);
    camera.near = 0.05;
    camera.far = 90;
    camera.lookAt(look.lerp(aim, k));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    rig.fresh = false;
    if (phase !== 'hub') return;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      tmp.copy(pt.at);
      if (i < 3) tmp.y += 0.1;
      tmp.project(camera);
      pt.x = (1 + tmp.x) * 0.5 * size.width;
      pt.y = (1 - tmp.y) * 0.5 * size.height;
      pt.visible = Math.abs(tmp.x) < 1 && Math.abs(tmp.y) < 1 && Math.abs(tmp.z) < 1;
    }
    onProject(points);
  }, -2);
  return null;
}
