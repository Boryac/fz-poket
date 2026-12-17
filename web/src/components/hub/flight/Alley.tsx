import { useEffect, useMemo } from 'react';
import * as T from 'three';
import { Sculpt, type Point } from './sculpt';

function buildHouses() {
  const m = new Sculpt();
  let seed = 1903;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 20; i++) {
      for (let lane = 0; lane < 4; lane++) {
        const z = 21 - i * 4.2 + (lane % 2) * 0.24;
        const x = sign * (3.4 + lane * 6.45 + rand() * 0.59);
        const ridge = -1.07 + rand() * 0.87 + lane * 0.71 + (i < 8 ? 0.96 : 0);
        const p = (w: number, h: number, d: number): Point => [x + w * sign, ridge + h, z + d];
        const extent = 6.8;
        const lift = (u: number) => 0.58 * Math.pow(Math.abs(u / extent * 2 - 1), 6);
        const pitch = (v: number) => -Math.pow(Math.abs(v) / 2.15, 0.68);
        m.face(p(0.24, -0.5, 2), p(0.24, -0.5, -2), p(0.24, -6, -2), p(0.24, -6, 2), '#755148', 0.4, 0.89);
        m.face(p(0.24, -1.03, 2.12), p(extent, -1.03, 2.12), p(extent, -6, 2.12), p(0.24, -6, 2.12), '#c2ad97', 0.52, 0.92);
        const tiles = lane === 0 && i < 14 ? 34 : 9;
        for (let j = 0; j < tiles; ++j) {
          const u = extent * j / tiles;
          const v = extent * (j + 1) / tiles;
          const a = lift(u);
          const b = lift(v);
          for (const dir of [-1, 1]) {
            for (let k = 0; k < 4; k++) {
              const r = dir * k * 0.56;
              const t = dir * (k + 1) * 0.56;
              m.face(p(u, a + pitch(r), r), p(v, b + pitch(r), r), p(v, b + pitch(t), t), p(u, a + pitch(t), t),
                '#394361', (0.78 + rand() * 0.4) * (j % 2 ? 0.72 : 1));
            }
          }
          m.face(p(u, a - 1, 2.24), p(v, b - 1, 2.24), p(v, b - 1.21, 2.24), p(u, a - 1.21, 2.24), '#312c39');
          m.face(p(u, a + 0.12, 0), p(v, b + 0.12, 0), p(v, b - 0.07, 0.16), p(u, a - 0.07, 0.16), '#282942');
        }
        if (lane > 0) continue;
        for (const d of [-2.1, 2.1]) {
          m.face(p(0, -0.2, d), p(1.1, -1.04, d), p(1.1, -6, d), p(0, -6, d), '#937568');
        }
        for (const h of [-1.25, -2.75, -3.04]) {
          m.face(p(-0.035, h, -2.1), p(-0.035, h, 2.1), p(-0.035, h - 0.12, 2.1), p(-0.035, h - 0.12, -2.1), '#472f32');
          m.face(p(-0.038, h, -2.1), p(-0.038, h, 2.1), p(-0.038, h - 0.014, 2.1), p(-0.038, h - 0.014, -2.1), '#d79547');
        }
        for (const u of [-1.92, 1.92]) {
          m.face(p(0, -1.25, u), p(0, -1.25, u + 0.145), p(0, -6, u + 0.145), p(0, -6, u), '#3d2929');
          m.face(p(0, -1.25, u), p(0.27, -1.25, u), p(0.27, -6, u), p(0, -6, u), '#805444');
        }
        // Curved parapet, glazed cap and a wooden arcade beneath the eaves.
        for (let j = 0; j < 24; j++) {
          const u = (j - 12) / 5.7;
          const v = (j - 11) / 5.7;
          const a = 0.43 + pitch(u) * 0.84 + 0.3 * (u / 2) ** 6;
          const b = 0.43 + pitch(v) * 0.84 + 0.3 * (v / 2) ** 6;
          m.face(p(0.028, a, u), p(0.028, b, v), p(0.028, -1.25, v), p(0.028, -1.25, u), '#c2b39d', 0.9, 0.61);
          m.face(p(-0.024, a + 0.155, u), p(-0.024, b + 0.155, v), p(-0.024, b, v), p(-0.024, a, u), '#2e3549');
          m.face(p(-0.024, a + 0.155, u), p(-0.024, b + 0.155, v), p(0.38, b + 0.155, v), p(0.38, a + 0.155, u), '#465474');
        }
        for (let j = 0; j < 9; ++j) {
          const u = (j - 4) * 0.36;
          const lit = i % 3 !== 0;
          m.face(p(0.2, -1.51, u), p(0.2, -1.51, u + 0.31), p(0.2, -2.72, u + 0.31), p(0.2, -2.72, u), lit ? '#ffad46' : '#383040', 0.27, 1.14);
          for (const h of [-1.68, -1.91, -2.42]) m.face(p(0.19, h, u), p(0.19, h, u + 0.31), p(0.19, h - 0.036, u + 0.31), p(0.19, h - 0.036, u), '#352329');
          m.face(p(0.19, -1.51, u + 0.15), p(0.19, -1.51, u + 0.17), p(0.19, -2.72, u + 0.17), p(0.19, -2.72, u + 0.15), '#352329');
        }
        if (i % 2 === 0) {
          m.oval(p(-0.24, -1.85, 1.46), [0.25, 0.32, 0.25], '#ff6728');
          for (const h of [-1.56, -2.14]) m.oval(p(-0.24, h, 1.46), [0.125, 0.05, 0.125], '#72342b', 6);
          m.face(p(-0.24, -1.13, 1.425), p(-0.24, -1.13, 1.49), p(-0.24, -2.4, 1.49), p(-0.24, -2.4, 1.425), '#9f4431');
        }
      }
    }
  }
  m.face([-12, -4.7, 21], [12, -4.7, 21], [12, -4.7, -74], [-12, -4.7, -74], '#594659');
  for (let k = 0; k < 75; ++k) {
    const z = 19 - k * 1.2;
    const left = -5 - rand() * 1.4;
    for (let j = 0; j < 6; ++j) {
      const u = left + 1.95 * j;
      const v = u + 1.921;
      m.face([u, -4.69, z], [v, -4.69, z], [v, -4.69, z - 1.15], [u, -4.69, z - 1.15], Math.abs(u + 1) < 1.5 ? '#947369' : '#725b63', rand() * 0.34 + 0.7);
    }
  }
  m.face([-6, 1.4, -41], [6, 1.4, -41], [6, -5, -41], [-6, -5, -41], '#bb9273', 0.73, 0.45);
  for (let j = -10; j < 10; j++) {
    const x = j * 0.59;
    const y = 1.4 + 0.00075 * x ** 4;
    const next = 1.4 + 0.00075 * (x + 0.59) ** 4;
    m.face([x, y + 0.25, -41], [x + 0.59, next + 0.25, -41], [x + 0.59, next - 0.23, -40.79], [x, y - 0.23, -40.79], '#31324b');
  }
  return m.geometry();
}

const sky = /* glsl */ `
varying vec3 dir;
float hash(vec2 v){
  vec3 p=fract(vec3(v.xyx)*.1031);
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float noise(vec2 p) {
  vec2 v=floor(p), t=fract(p);
  t=t*t*(3.-2.*t);
  return mix(mix(hash(v),hash(v+vec2(1.,0.)),t.x),mix(hash(v+vec2(0.,1.)),hash(v+1.),t.x),t.y);
}
float clouds(vec2 p){
  return noise(p)*.55+noise(p*2.25)*.3+noise(p*4.6)*.15;
}
void main(){
  vec3 n=normalize(dir);
  vec3 sun=normalize(vec3(-.59,.135,-1.));
  float d=distance(n,sun);
  float y=max(n.y,0.);
  vec3 col=mix(vec3(1.,.51,.28),vec3(.32,.29,.5),smoothstep(0.,.23,y));
  col=mix(col,vec3(.04,.096,.29),smoothstep(.16,.72,y));
  vec2 p=n.xz/(y+.15);
  float cloud=clouds(p*2.);
  col=mix(col,mix(vec3(.98,.51,.31),vec3(.24,.23,.36),smoothstep(.4,.66,cloud)),smoothstep(.43,.7,cloud)*smoothstep(.04,.25,y)*.74);
  col+=vec3(1.,.58,.22)*exp(-d*5.)+vec3(1.,.92,.74)*(1.-smoothstep(.049,.052,d));
  float h=clouds(vec2(n.x*9.,n.z*9.));
  col=mix(col,vec3(.64,.38,.38),1.-smoothstep(.0,.004,n.y-h*.16+.018));
  col=mix(col,vec3(.43,.29,.36),1.-smoothstep(.0,.004,n.y-h*.13+.056));
  col=mix(col,vec3(.18,.15,.24),1.-smoothstep(-.13,.01,n.y));
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}
`;

export function Alley() {
  const houses = useMemo(buildHouses, []);
  useEffect(() => () => houses.dispose(), [houses]);
  const dust = useMemo(() => {
    const pts = new Float32Array(320 * 3);
    let seed = 61;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < pts.length; i += 3) {
      pts[i] = random() * 12 - 6;
      pts[i + 1] = random() * 9 - 3;
      pts[i + 2] = random() * 42 - 27;
    }
    return pts;
  }, []);
  return <>
    <mesh frustumCulled={false} renderOrder={-2}>
      <sphereGeometry args={[42, 32, 20]} />
      <shaderMaterial
        vertexShader={`varying vec3 dir; void main() {dir=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`}
        fragmentShader={sky} side={T.BackSide} depthWrite={false} />
    </mesh>
    <mesh geometry={houses}>
      <meshBasicMaterial vertexColors side={T.DoubleSide} />
    </mesh>
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[dust, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#ffca71" transparent opacity={0.65} blending={T.AdditiveBlending} depthWrite={false} size={0.019} />
    </points>
  </>;
}
