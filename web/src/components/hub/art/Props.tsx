import { useMemo } from 'react';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { bronze, Contact, gold, Parts, red, Rigid, tau, useMap } from './geometry';

type Kind = 'packs' | 'collection' | 'divination' | 'can' | 'ink' | 'tea';
type XYZ = [number, number, number];

function medal(p: Parts, pos: XYZ) {
  const [x, y, z] = pos;
  p.bar(pos, [x, y + 0.026, z], 0.079, bronze, 0.079, 24);
  p.ring([x, y + 0.027, z], 0.075, 0.004, gold);
  for (let i = 0; i < 8; i++)
    p.ball(
      [x + Math.cos((i * tau) / 8) * 0.036, y + 0.029, z + Math.sin((i * tau) / 8) * 0.036],
      [0.015, 0.007, 0.015],
      gold,
    );
  p.ball([x, y + 0.03, z], [0.021, 0.014, 0.021], red);
}

function packs(p: Parts) {
  for (let i = 0; i < 4; i++) {
    const turn = [0, -0.09, 0.03, 0][i];
    const x = (i % 2) * 0.012;
    const y = 0.025 + i * 0.052;
    p.block([x, y, 0], [0.518, 0.049, 0.664], i === 3 ? red : '#7d1713', 0.009, turn);
    p.block([x, y - 0.012, 0], [0.522, 0.004, 0.667], i === 3 ? gold : bronze, 0, turn);
    p.block([x, y + 0.015, 0], [0.522, 0.004, 0.667], bronze, 0, turn);
  }
  p.block([0.011, 0.105, 0.004], [0.535, 0.212, 0.014], '#5d2411', 0.003);
  p.block([0.011, 0.106, 0.004], [0.538, 0.214, 0.004], gold, 0);
  medal(p, [0.011, 0.215, 0.004]);
}

function collection(p: Parts) {
  const blue = '#13303a';
  for (const y of [0.018, 0.122]) p.block([-0.083, y, 0], [0.568, 0.03, 0.678], blue);
  p.block([-0.345, 0.069, 0], [0.055, 0.14, 0.673], blue, 0.019);
  p.block([-0.058, 0.066, 0], [0.494, 0.083, 0.65], '#e7bc7c');
  for (let i = 0; i < 8; i++) p.block([-0.058, 0.032 + i * 0.01, 0], [0.495, 0.002, 0.652], '#956439', 0);
  p.bar([-0.293, 0.14, -0.33], [-0.293, 0.14, 0.33], 0.003, '#e7c880');
  for (let i = -2; i <= 2; i++) {
    const z = 0.132 * i;
    p.line(
      [
        [-0.293, 0.14, z],
        [-0.365, 0.138, z],
        [-0.38, 0.12, z],
        [-0.38, 0.02, z],
        [-0.368, 0.005, z],
        [-0.293, 0.005, z],
      ],
      0.004,
      '#ffe2ac',
    );
    p.ball([-0.292, 0.14, z], [0.007, 0.005, 0.007], gold);
  }
  for (let i = 0; i < 2; i++)
    p.block([0.235 + i * 0.065, 0.009 + i * 0.008, -0.017], [0.293, 0.008, 0.438], '#f9dab0', 0.003, 0.14 + i * 0.12);
}

// The paired jiaobei blocks share a crescent footprint and opposite resting faces.
function moon(domed: boolean) {
  const n = 24;
  const vertices: number[] = [],
    indices: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (Math.PI * i) / n;
    const r = 0.164 * Math.sin(t),
      x = -0.24 * Math.cos(t);
    const shift = 0.035 * Math.sin(t);
    // Trace the section from its lacquered base over the curved back to the inner edge.
    const profile = [
      [0.025, 0],
      [0.95, 0],
      [1, 0.05],
      [1, 0.29],
      [0.955, 0.46],
      [0.845, 0.69],
      [0.63, 0.89],
      [0.4, 0.97],
      [0.21, 0.94],
      [0.09, 0.81],
      [0.02, 0.62],
      [0, 0.25],
      [0, 0.05],
      [0.025, 0],
    ];
    for (let j = 0; j < profile.length; j++) {
      const [z, y] = profile[j];
      vertices.push(x, r * y, shift + r * z);
      const k = i * profile.length + j;
      if (i && j) indices.push(k - profile.length - 1, k - 1, k, k - profile.length - 1, k, k - profile.length);
    }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  shape.setIndex(indices);
  shape.computeVertexNormals();
  if (!domed) shape.rotateX(Math.PI).translate(0, 0.159, 0);
  return shape;
}
function divination(p: Parts) {
  p.lathe(
    [
      [0, 0],
      [0.431, 0],
      [0.44, 0.014],
      [0.47, 0.031],
      [0.485, 0.086],
      [0.48, 0.095],
      [0.456, 0.088],
      [0.427, 0.04],
      [0, 0.038],
    ],
    '#835027',
    [0, 0, 0],
    56,
  );
  p.ring([0, 0.094, 0], 0.475, 0.008, gold);
  p.ring([0, 0.04, 0], 0.375, 0.005, bronze);
  p.ring([0, 0.04, 0], 0.35, 0.003, gold);
  for (let i = 0; i < 36; i++) {
    const a = (i * tau) / 36;
    p.ball([Math.sin(a) * 0.48, 0.065, Math.cos(a) * 0.48], [0.017, 0.013, 0.017], bronze);
  }
  for (const side of [-1, 1]) {
    p.add(moon(side === 1).rotateY(side === 1 ? 1.27 : 1.05), '#ba2414', [side * 0.057, 0.043, side * 0.046]);
  }
}

function ink(p: Parts) {
  p.block([0.095, 0.054, 0.01], [0.543, 0.108, 0.674], '#33323a', 0.04);
  p.block([0.095, 0.106, 0.01], [0.48, 0.014, 0.6], '#1f2530', 0.006);
  p.block([0.095, 0.114, 0.01], [0.445, 0.007, 0.568], '#11151e', 0.003);
  p.ring([0.095, 0.116, -0.048], 0.163, 0.012, '#384653');
  p.bar([0.095, 0.116, -0.048], [0.095, 0.122, -0.048], 0.155, '#090f1a', 0.155, 32);
  for (let i = 0; i < 8; i++) {
    const angle = (i * tau) / 8;
    p.ball([0.093 + 0.039 * Math.cos(angle), 0.12, 0.205 + 0.039 * Math.sin(angle)], [0.021, 0.009, 0.021], bronze);
  }
  p.block([-0.247, 0.042, 0.035], [0.076, 0.084, 0.523], '#241815', 0.012, -0.28);
  for (const z of [-0.198, -0.176, 0.177]) {
    p.ring([-0.247 - z * 0.275, 0.042, 0.035 + z * 0.96], 0.025, 0.008, gold);
  }
  p.bar([-0.326, 0.025, 0.346], [-0.487, 0.025, -0.195], 0.019, bronze, 0.024);
  p.bar([-0.487, 0.025, -0.195], [-0.496, 0.025, -0.227], 0.024, gold);
  p.bar([-0.496, 0.025, -0.227], [-0.527, 0.025, -0.321], 0.023, '#282126', 0.003);
}

function can(p: Parts) {
  const celadon = '#739792';
  p.lathe(
    [
      [0, 0],
      [0.23, 0],
      [0.24, 0.03],
      [0.23, 0.354],
      [0.2, 0.43],
      [0.18, 0.43],
      [0.205, 0.35],
      [0.21, 0.04],
      [0, 0.04],
    ],
    celadon,
  );
  for (const y of [0.018, 0.05, 0.319, 0.34, 0.418]) p.ring([0, y, 0], y > 0.39 ? 0.199 : 0.234, 0.011, bronze);
  p.line(
    [
      [-0.212, 0.333, 0],
      [-0.331, 0.35, 0],
      [-0.397, 0.244, 0],
      [-0.32, 0.108, 0],
      [-0.209, 0.098, 0],
    ],
    0.024,
    bronze,
  );
  p.line(
    [
      [-0.205, 0.383, 0],
      [-0.185, 0.565, 0],
      [0, 0.66, 0],
      [0.181, 0.574, 0],
      [0.194, 0.389, 0],
    ],
    0.018,
    bronze,
    20,
  );
  p.bar([0.155, 0.08, 0], [0.51, 0.44, 0], 0.07, celadon, 0.03);
  p.bar([0.5, 0.43, 0], [0.548, 0.478, 0], 0.032, bronze, 0.083);
  p.bar([0.548, 0.478, 0], [0.56, 0.49, 0], 0.082, gold, 0.083);
  for (let i = 0; i < 7; i++) {
    const u = 0.033 * Math.cos((i * tau) / 7),
      v = 0.049 * Math.sin((i * tau) / 7);
    p.ball([0.559 + u, 0.491 - u, v], [0.007, 0.007, 0.007], '#291c11');
  }
  p.bar([0, 0.374, 0], [0, 0.38, 0], 0.195, '#16373b', 0.194, 24);
}

function tea(p: Parts) {
  const porcelain = '#f7ebd0';
  p.lathe(
    [
      [0, 0],
      [0.227, 0],
      [0.224, 0.027],
      [0.423, 0.06],
      [0.43, 0.08],
      [0.408, 0.08],
      [0.221, 0.04],
      [0, 0.04],
    ],
    porcelain,
  );
  p.ring([0, 0.081, 0], 0.422, 0.007, gold);
  p.lathe(
    [
      [0, 0.041],
      [0.133, 0.041],
      [0.134, 0.079],
      [0.191, 0.097],
      [0.243, 0.155],
      [0.29, 0.273],
      [0.309, 0.306],
      [0.298, 0.313],
      [0.272, 0.277],
      [0.22, 0.167],
      [0.14, 0.108],
      [0, 0.088],
    ],
    porcelain,
    [0, 0, 0],
    40,
  );
  for (const y of [0.064, 0.277, 0.308])
    p.ring([0, y, 0], y < 0.1 ? 0.134 : y > 0.3 ? 0.306 : 0.292, 0.006, y > 0.3 ? gold : '#225665');
  p.bar([0, 0.241, 0], [0, 0.253, 0], 0.267, '#b45717', 0.267, 40);
  p.ring([0, 0.254, 0], 0.253, 0.003, '#f9b747');
  for (let i = 0; i < 24; i++) {
    const a = (i * tau) / 24;
    p.bar(
      [0.221 * Math.sin(a), 0.128, 0.221 * Math.cos(a)],
      [0.274 * Math.sin(a), 0.232, 0.274 * Math.cos(a)],
      0.016,
      '#236072',
      0.004,
    );
  }
}

const builders = { packs, collection, divination, ink, can, tea };

function Covers({ book }: { book: boolean }) {
  const map = useMap('covers');
  const geometry = useMemo(() => {
    const faces = new T.BufferGeometry();
    const v: number[] = [],
      uv: number[] = [];
    function put(pos: XYZ, w: number, h: number, a: number, tile: number) {
      for (const [u, t] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ]) {
        const x = (u - 0.5) * w,
          z = (0.5 - t) * h;
        v.push(pos[0] + x * Math.cos(a) + z * Math.sin(a), pos[1], pos[2] - x * Math.sin(a) + z * Math.cos(a));
        uv.push((tile + u * 0.996 + 0.002) / 3, t);
      }
    }
    if (book) {
      put([-0.048, 0.138, 0], 0.47, 0.648, 0, 1);
      put([0.3, 0.022, -0.017], 0.271, 0.413, 0.26, 2);
    } else put([0.012, 0.206, 0], 0.504, 0.651, 0, 0);
    faces.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    faces.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    faces.computeVertexNormals();
    return faces;
  }, [book]);
  if (!map) return null;
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial map={map} emissiveMap={map} emissive="#fff8df" emissiveIntensity={0.15} />
    </mesh>
  );
}

export function Prop({ kind }: { kind: Kind }) {
  const geometry = useMemo(() => {
    const p = new Parts();
    builders[kind](p);
    return p.build();
  }, [kind]);
  return (
    <group>
      <Contact size={kind === 'divination' ? [1.18, 1.18] : kind === 'packs' ? [0.84, 1] : [1.05, 0.95]} />
      <Rigid geometry={geometry} warmth={0.015} />
      {(kind === 'packs' || kind === 'collection') && <Covers book={kind === 'collection'} />}
    </group>
  );
}

export function Desk({ width, depth }: { width: number; depth: number }) {
  const map = useMap('timber');
  const geometry = useMemo(() => new RoundedBoxGeometry(width, 0.203, depth, 2, 0.034), [width, depth]);
  return (
    <group>
      <mesh position-y={-0.102} geometry={geometry} receiveShadow>
        <meshStandardMaterial
          key={map?.uuid}
          map={map}
          color={map ? '#c3ac9e' : '#9c4820'}
          roughness={0.58}
          bumpMap={map}
          bumpScale={0.007}
          emissiveMap={map}
          emissive="#fab96b"
          emissiveIntensity={0.035}
        />
      </mesh>
      <mesh position-y={-0.32} receiveShadow>
        <boxGeometry args={[width - 0.15, 0.31, depth - 0.12]} />
        <meshStandardMaterial color="#672c0f" roughness={0.7} />
      </mesh>
      <mesh position-y={-0.225}>
        <boxGeometry args={[width - 0.137, 0.018, depth - 0.11]} />
        <meshStandardMaterial color={bronze} metalness={0.23} roughness={0.46} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side} position={[side * (width * 0.5 - 0.26), -0.44, depth * 0.5 - 0.23]}>
          <mesh position-y={-2}>
            <boxGeometry args={[0.18, 4, 0.18]} />
            <meshStandardMaterial color="#60260f" roughness={0.63} />
          </mesh>
          <mesh position-y={-0.08}>
            <boxGeometry args={[0.205, 0.048, 0.205]} />
            <meshStandardMaterial color={bronze} metalness={0.4} roughness={0.45} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
