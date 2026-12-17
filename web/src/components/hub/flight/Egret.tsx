import { useEffect, useMemo, useRef } from 'react';
import * as T from 'three';
import { useFrame } from '@react-three/fiber';
import { Sculpt, type Point } from './sculpt';

const white = '#fcf6ec';

function plume(m: Sculpt, [x, y, z]: Point, dx: number, dz: number, width: number, lift: number, color: string) {
  const d = Math.hypot(dx, dz);
  for (let i = 0; i <= 8; ++i) {
    const a = i / 8;
    const f = Math.sin(Math.PI * a);
    const w = width * Math.pow(f, 0.42);
    const cx = x + dx * a - 0.012 * f;
    const cy = y + lift * a * a + 0.025 * f;
    const cz = z + dz * a;
    const p = m.point([cx - (w * dz) / d, cy - 0.008, cz + (w * dx) / d], color, 0.81);
    m.point([cx, cy, cz], color);
    m.point([cx + (w * dz) / d, cy - 0.012, cz - (w * dx) / d], color, 0.95);
    if (i) {
      m.quad(p - 3, p - 2, p + 1, p);
      m.quad(p - 2, p - 1, p + 2, p + 1);
    }
  }
}

function torso() {
  const m = new Sculpt();
  m.profile(
    white,
    [
      [[0, 0.2, -0.55], 0.035, 0.04],
      [[0, 0.176, -0.47], 0.047, 0.062],
      [[0, 0.152, -0.414], 0.056, 0.085],
      [[0, 0.111, -0.382], 0.061, 0.112],
      [[0, 0.044, -0.35], 0.076, 0.144],
      [[0, 0, -0.29], 0.106, 0.146],
      [[0, 0, -0.18], 0.14, 0.137],
      [[0, 0, 0], 0.151, 0.136],
      [[0, 0.018, 0.18], 0.12, 0.106],
      [[0, 0.03, 0.34], 0.069, 0.046],
      [[0, 0.04, 0.44], 0.002, 0.002],
    ],
    18,
  );
  m.oval([0, 0.205, -0.554], [0.069, 0.076, 0.111], white, 16);
  m.profile('#dda33d', [
    [[0, 0.163, -0.96], 0, 0],
    [[0, 0.182, -0.698], 0.02, 0.019],
    [[0, 0.195, -0.59], 0.049, 0.039],
  ]);
  for (const side of [-1, 1]) {
    m.oval([side * 0.06, 0.215, -0.58], [0.014, 0.016, 0.018], '#e6ad40');
    m.oval([side * 0.068, 0.215, -0.583], [0.011, 0.01, 0.012], '#182334');
    m.oval([side * 0.077, 0.22, -0.586], [0.003, 0.003, 0.003], white, 6);
    plume(m, [0, 0.263, -0.574], 0.03 * side, 0.27, 0.023, -0.06, white);
    m.profile(
      '#25263a',
      [
        [[0.059 * side, -0.042, 0.145], 0.026, 0.026],
        [[0.047 * side, -0.071, 0.52], 0.011, 0.011],
        [[0.047 * side, -0.072, 0.56], 0.016, 0.016],
        [[0.044 * side, -0.063, 0.88], 0.008, 0.008],
      ],
      7,
    );
    for (let toe = -1; toe <= 1; toe++)
      m.profile(
        '#ca9137',
        [
          [[0.044 * side, -0.063, 0.86], 0.01, 0.01],
          [[0.044 * side + toe * 0.021, -0.09, 0.977 - Math.abs(toe) * 0.027], 0.001, 0.001],
        ],
        5,
      );
  }
  return m.geometry();
}

function wing(outer: boolean) {
  const m = new Sculpt();
  if (outer) {
    for (let i = 0; i < 13; i++) {
      const t = i / 12;
      plume(
        m,
        [-0.066 + t * 0.19, t * 0.014, 0.125 - t * 0.21],
        0.167 + 0.46 * Math.sin(t * Math.PI * 0.62),
        0.42 - 0.35 * t,
        0.059 - 0.023 * t,
        t * 0.09 - 0.048,
        white,
      );
    }
    for (let i = 0; i < 10; ++i)
      plume(m, [-0.09, 0.024, 0.098 - i * 0.023], 0.15 + i * 0.041, 0.25 - i * 0.02, 0.075, 0, '#fff8e9');
  } else {
    for (let i = 0; i < 15; ++i) {
      const t = i / 14;
      plume(
        m,
        [0.055 + 0.605 * t, 0.035 * Math.sin(t * Math.PI), -0.095 - 0.101 * t],
        0.075 + 0.105 * t,
        0.48 + 0.085 * Math.sin((t * Math.PI) / 1.33),
        0.069,
        -0.036,
        white,
      );
    }
    for (let j = 0; j < 2; ++j) {
      for (let i = 0; i < 12; ++i) {
        const t = i / 11;
        plume(
          m,
          [0.027 + 0.611 * t, 0.064 + 0.036 * Math.sin(t * Math.PI), -0.15 - 0.108 * t],
          0.092,
          0.367 - j * 0.137,
          0.071,
          -0.029 + j * 0.038,
          '#fff8e9',
        );
      }
    }
    m.oval([0.243, 0.064, -0.085], [0.29, 0.058, 0.125], white);
    m.oval([0.52, 0.079, -0.16], [0.24, 0.047, 0.096], white);
  }
  return m.geometry();
}

function tail() {
  const m = new Sculpt();
  for (let i = -5; i <= 5; i++)
    plume(m, [0, Math.abs(i) * -0.004, 0], i * 0.034, 0.388 - i * i * 0.002, 0.036, -0.034, white);
  return m.geometry();
}

export function egretParts() {
  return [torso(), wing(false), wing(true), tail()];
}

export function egretPose(t: number) {
  const a = t * 7.5 + 0.5 * Math.sin(3 * t);
  const glide = 1 - 0.91 * T.MathUtils.smootherstep(t, 1.6, 2.65) + 0.85 * T.MathUtils.smootherstep(t, 3.35, 3.96);
  return {
    shoulder: 0.115 + glide * Math.sin(a) * 0.64,
    wrist: 0.02 + glide * Math.sin(a - 1.05) * 0.51,
    fold: -glide * (0.1 + Math.sin(a - 0.5) * 0.112),
    tail: 0.067 * Math.sin(a - 1.5),
    lift: 0.032 * Math.sin(a + Math.PI) * glide,
  };
}

export function Egret({ time }: { time: { current: number } }) {
  const geometry = useMemo(egretParts, []);
  const material = useMemo(
    () => new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.81 }),
    [],
  );
  useEffect(
    () => () => {
      for (const part of geometry) part.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const root = useRef<T.Group>(null);
  useFrame(() => {
    const t = time.current;
    const pose = egretPose(t);
    for (let i = 0; i < 2; ++i) {
      const shoulder = root.current!.children[i].children[0];
      shoulder.rotation.z = pose.shoulder;
      const wrist = shoulder.children[1];
      wrist.rotation.z = pose.wrist;
      wrist.rotation.y = pose.fold;
    }
    root.current!.children[2].rotation.x = pose.tail;
    root.current!.position.y = pose.lift;
  });
  return (
    <group ref={root}>
      {[-1, 1].map((side) => (
        <group scale-x={side} key={side}>
          <group>
            <mesh geometry={geometry[1]} material={material} />
            <group position={[0.69, 0.04, -0.157]}>
              <mesh geometry={geometry[2]} material={material} />
            </group>
          </group>
        </group>
      ))}
      <mesh geometry={geometry[3]} material={material} position={[0, 0.074, 0.2]} />
      <mesh geometry={geometry[0]} material={material} />
    </group>
  );
}
