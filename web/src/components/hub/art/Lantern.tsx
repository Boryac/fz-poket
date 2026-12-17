import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bronze, gold, Parts, red, Rigid, tau, useMap } from './geometry';

const turn = tau / 5;
const half = Math.tan(turn / 2);
const base = 0.75,
  top = 0.91,
  h = 0.645;

function ornament(parts: Parts, y: number, z: number) {
  for (let j = 0; j < 8; j++) {
    const a = (j * tau) / 8;
    parts.ball([0.065 * Math.cos(a), y + 0.045 * Math.sin(a), z], [0.036, 0.028, 0.026], gold);
  }
  parts.ball([0, y, z + 0.018], [0.049, 0.046, 0.033], bronze);
  parts.ball([0, y, z + 0.04], [0.027, 0.027, 0.024], '#ef6c30');
}

export function frameParts() {
  const p = new Parts();
  p.bar([top * half, h, top], [base * half, -h, base], 0.045, red, 0.038, 14);
  for (const t of [0, 0.028, 0.18, 0.22, 0.76, 0.8, 0.965, 1]) {
    const z = top + (base - top) * t;
    p.ball([z * half, h * (1 - 2 * t), z], [0.062, 0.032, 0.062], t < 0.1 || t > 0.9 ? gold : '#8e180c');
  }
  for (const sign of [1, -1]) {
    const d = sign > 0 ? top : base;
    const y = sign * h,
      w = d * half;
    const slope = sign > 0 ? 0.103 : 0;
    p.bar([0, y + slope, d], [w, y, d], 0.043, bronze);
    p.bar([0, y + slope, d], [-w, y, d], 0.043, bronze);
    for (const side of [1, -1]) {
      p.bar([0, y + slope, d + 0.032], [w * side, y, d + 0.032], 0.013, gold);
      p.ball([side * w, y, d], [0.071, 0.082, 0.071], bronze);
      const crest: [number, number][] = [
        [0, 0],
        [0.26, 0.05],
        [0.48, 0.13],
        [0.69, 0.095],
        [0.67, 0.055],
        [0.55, 0.062],
        [0.57, 0.09],
      ];
      p.line(
        crest.map(([x, v]) => [x * w * side, y + slope * (1 - x) + sign * v, d]),
        0.019,
        red,
        18,
      );
      p.line(
        [
          [0.67 * w * side, y + slope * 0.33 + 0.035 * sign, d],
          [0.85 * w * side, y + 0.095 * sign, d],
          [w * side, y, d],
        ],
        0.017,
        gold,
      );
    }
    ornament(p, y + slope + sign * 0.046, d + 0.025);
  }
  p.bar([top * half, 0.68, top], [0, 1.04, 0], 0.021, gold);
  const unit = p.build(),
    frame = new Parts();
  frame.add(
    new T.CylinderGeometry(0.076, top / Math.cos(turn / 2), 0.357, 5, 1, false, turn / 2),
    '#6b1714',
    [0, 0.8645, 0],
  );
  frame.add(new T.CylinderGeometry(0.929, 0.87, 0.062, 5, 1, false, turn / 2), '#721b0d', [0, -0.674, 0]);
  frame.ring([0, 1.057, 0], 0.12, 0.018, gold);
  frame.ball([0, 1.06, 0], [0.083, 0.06, 0.083], bronze);
  frame.ring([0, 1.173, 0], 0.072, 0.015, gold, true);
  return [frame.build(), unit] as const;
}

function mergeFaces(cap: T.BufferGeometry, side: T.BufferGeometry) {
  const parts = [cap, ...Array.from({ length: 5 }, (_, index) => side.clone().rotateY(index * turn))];
  return mergeGeometries(parts);
}

export function paper(i: number) {
  const w = base * half,
    W = top * half;
  const g = new T.BufferGeometry();
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute([-w, -h, base, w, -h, base, W, h, top, 0, h + 0.103, top, -W, h, top], 3),
  );
  const u = (i % 3) / 3,
    v = 1 - Math.floor(i / 3) * 0.5;
  g.setAttribute(
    'uv',
    new T.Float32BufferAttribute(
      [u + 0.001, v - 0.499, u + 0.332, v - 0.499, u + 0.332, v - 0.038, u + 0.1667, v - 0.001, u + 0.001, v - 0.038],
      2,
    ),
  );
  g.setIndex([0, 1, 2, 0, 2, 4, 2, 3, 4]);
  g.computeVertexNormals();
  return g.rotateY(i * turn);
}

export function tassel(long: boolean) {
  const p = new Parts();
  p.ring([0, -0.037, 0], 0.027, 0.007, gold, true);
  p.ball([0, -0.1, 0], [0.041, 0.049, 0.041], gold);
  p.ring([0, -0.145, 0], 0.034, 0.009, bronze);
  p.ring([0, -0.16, 0], 0.034, 0.007, gold);
  for (let i = 0; i < 14; i++) {
    const x = Math.sin((i * tau) / 14),
      z = Math.cos((i * tau) / 14);
    p.bar(
      [0.026 * x, -0.164, 0.026 * z],
      [0.049 * x, long ? -0.48 : -0.32, 0.049 * z],
      0.008,
      i % 2 ? red : '#e24525',
      0.011,
      4,
    );
  }
  return p.build();
}

interface LanternProps {
  angle: MutableRefObject<number>;
  lit: boolean;
  unlocked: number[];
}

export function Lantern({ angle, lit, unlocked }: LanternProps) {
  const group = useRef<T.Group>(null);
  const fringes = useRef<T.Group>(null);
  const map = useMap('silk');
  const frame = useMemo(() => mergeFaces(...frameParts()), []);
  const panels = useMemo(() => Array.from({ length: 5 }, (_, i) => paper(i)), []);
  const tassels = useMemo(() => [tassel(true), tassel(false)], []);
  const materials = useRef<(T.MeshStandardMaterial | null)[]>([]);
  const velocity = useRef(0);
  useFrame(({ clock }, dt) => {
    const body = group.current;
    if (!body) return;
    velocity.current = T.MathUtils.damp(
      velocity.current,
      T.MathUtils.clamp((angle.current - body.rotation.y) / Math.max(0.005, dt), -5, 5),
      8,
      dt,
    );
    body.rotation.y = angle.current;
    fringes.current?.children.forEach((f, i) => {
      const yaw = (i * turn) / 2;
      const tilt = 0.052 * velocity.current + 0.03 * Math.sin(clock.elapsedTime * 1.72 + i);
      f.rotation.z = -Math.cos(yaw) * tilt;
      f.rotation.x = -Math.sin(yaw) * tilt;
    });
    materials.current.forEach((m, i) => {
      if (!m) return;
      const power =
        lit && map ? (unlocked.includes(i + 1) ? 1.12 + 0.028 * Math.sin(clock.elapsedTime * 3.2) : 0.14) : 0.018;
      m.emissiveIntensity = T.MathUtils.damp(m.emissiveIntensity, power, 6, dt);
    });
  });
  return (
    <group ref={group}>
      <Rigid geometry={frame} warmth={lit ? 0.105 : 0.015} />
      {panels.map((g, i) => (
        <mesh geometry={g} key={i}>
          <meshStandardMaterial
            key={map?.uuid}
            ref={(m) => {
              materials.current[i] = m;
            }}
            map={map}
            color={!map ? '#422417' : !lit ? '#414863' : unlocked.includes(i + 1) ? '#56412c' : '#333848'}
            roughness={0.9}
            emissiveMap={map}
            emissive={unlocked.includes(i + 1) ? '#fff2de' : '#989abe'}
            emissiveIntensity={0.02}
          />
        </mesh>
      ))}
      <group ref={fringes}>
        {Array.from({ length: 10 }, (_, i) => {
          const z = i % 2 ? base / Math.cos(turn / 2) : base;
          return (
            <group key={i} position={[z * Math.sin((i * turn) / 2), -0.755, z * Math.cos((i * turn) / 2)]}>
              <Rigid geometry={tassels[i % 2]} warmth={lit ? 0.09 : 0.01} />
            </group>
          );
        })}
      </group>
    </group>
  );
}

export function RoundLamp({ lit }: { lit: boolean }) {
  const cage = useMemo(() => {
    const p = new Parts();
    p.bar([0, 0.125, 0], [0, 0.29, 0], 0.005, bronze);
    for (const y of [-0.122, 0.122]) p.bar([0, y - 0.018, 0], [0, y + 0.018, 0], 0.072, bronze, 0.072, 16);
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16;
      p.line(
        Array.from({ length: 9 }, (_, j) => {
          const lat = 1.2 * (j / 4 - 1);
          return [Math.cos(lat) * Math.sin(a) * 0.18, Math.sin(lat) * 0.128, Math.cos(lat) * Math.cos(a) * 0.18];
        }),
        0.0024,
        '#671108',
      );
    }
    for (let i = -4; i <= 4; i++)
      p.ring([0, i * 0.022, 0], 0.18 * Math.sqrt(1 - ((i * 0.022) / 0.128) ** 2), 0.0015, '#a93212');
    p.ball([0, -0.152, 0], [0.026, 0.025, 0.026], gold);
    p.bar([0, -0.167, 0], [0, -0.3, 0], 0.011, red, 0.024);
    return p.build();
  }, []);
  return (
    <group>
      <Rigid geometry={cage} warmth={lit ? 0.22 : 0.07} />
      <mesh scale={[0.18, 0.128, 0.18]}>
        <sphereGeometry args={[1, 32, 20]} />
        <meshStandardMaterial
          color="#e43410"
          emissive="#ff5713"
          emissiveIntensity={lit ? 1.65 : 0.13}
          roughness={0.68}
        />
      </mesh>
    </group>
  );
}
