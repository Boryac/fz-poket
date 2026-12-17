import { useEffect, useMemo, useState } from 'react';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type XYZ = [number, number, number];
export const tau = 2 * Math.PI;
export const gold = '#f3ae4a',
  bronze = '#a15a20',
  red = '#ad2018';
export const vec = (v: XYZ) => new T.Vector3(...v);

// Batch all the painted pieces of a rigid part. Keep a separate mesh only for articulated parts and maps.
export class Parts {
  private pieces: T.BufferGeometry[] = [];
  add(shape: T.BufferGeometry, color: string, pos: XYZ = [0, 0, 0]) {
    const c = new T.Color(color);
    const geo = shape.index ? shape.toNonIndexed() : shape;
    const colors = new Float32Array(geo.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));
    geo.deleteAttribute('uv');
    this.pieces.push(geo.translate(...pos));
  }
  block(pos: XYZ, size: XYZ, color: string, bevel = 0.008, turn = 0) {
    const shape = bevel ? new RoundedBoxGeometry(...size, 1, bevel) : new T.BoxGeometry(...size);
    this.add(shape.rotateY(turn), color, pos);
  }
  ball(pos: XYZ, size: XYZ, color: string) {
    this.add(new T.SphereGeometry(1, 10, 6).scale(...size), color, pos);
  }
  bar(a: XYZ, b: XYZ, r: number, color: string, end = r, segments = 10) {
    const axis = vec(b).sub(vec(a));
    const shape = new T.CylinderGeometry(end, r, axis.length(), segments);
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), axis.normalize()));
    this.add(shape, color, vec(a).lerp(vec(b), 0.5).toArray());
  }
  line(path: XYZ[], r: number, color: string, steps = 12) {
    this.add(new T.TubeGeometry(new T.CatmullRomCurve3(path.map(vec)), steps, r, 5, false), color);
  }
  lathe(profile: [number, number][], color: string, pos: XYZ = [0, 0, 0], count = 28) {
    this.add(
      new T.LatheGeometry(
        profile.map(([x, y]) => new T.Vector2(x, y)),
        count,
      ),
      color,
      pos,
    );
  }
  ring(pos: XYZ, r: number, gauge: number, color: string, vertical = false) {
    this.add(new T.TorusGeometry(r, gauge, 6, 28).rotateX(vertical ? 0 : -Math.PI / 2), color, pos);
  }
  build() {
    const mesh = mergeGeometries(this.pieces);
    this.pieces.length = 0;
    return mesh;
  }
}

export function Rigid({ geometry, warmth = 0.07 }: { geometry: T.BufferGeometry; warmth?: number }) {
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial
        vertexColors
        roughness={0.43}
        metalness={0.12}
        emissive="#ff8131"
        emissiveIntensity={warmth}
      />
    </mesh>
  );
}

export function useMap(id: string) {
  const [map, setMap] = useState<T.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    const texture = new T.TextureLoader().load('/assets/hub/art/' + id + '.webp', (t) => {
      if (alive) setMap(t);
    });
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    return () => {
      alive = false;
      texture.dispose();
    };
  }, [id]);
  return map;
}

export function Contact({ size }: { size: [number, number] }) {
  const map = useMemo(() => {
    const pixels = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 4096; i++) {
      const d = Math.hypot(((i % 64) - 31.5) / 32, (Math.floor(i / 64) - 31.5) / 32);
      pixels[i * 4 + 3] = Math.max(0, Math.min(184, 430 * (1 - d)));
    }
    const t = new T.DataTexture(pixels, 64, 64);
    t.magFilter = T.LinearFilter;
    t.needsUpdate = true;
    return t;
  }, []);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0.003}>
      <planeGeometry args={size} />
      <meshBasicMaterial transparent depthWrite={false} map={map} />
    </mesh>
  );
}
