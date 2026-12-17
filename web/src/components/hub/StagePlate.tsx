import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLATE_DEPTH_AMP, type HubPalette } from '@/data/hub';

const VERTEX_SHADER = /* glsl */ `
uniform sampler2D uDepth;
uniform float uDepthAmp;
varying vec2 vUv;
varying float vDepth;

void main() {
  vUv = uv;
  float d = texture2D(uDepth, uv).r;
  vDepth = d;
  vec3 p = position;
  // 真 2.5D 深度位移：按灰度 Depth Map 把画心顶点沿 Z 推出/推入，而非 UV 扭曲
  p.z += (d - 0.5) * uDepthAmp;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uPlate;
uniform float uReveal;
uniform float uSweep;
uniform float uTime;
uniform float uVignette;
uniform float uExposure;
uniform vec3 uHaze;
uniform vec3 uTint;
uniform vec3 uPaper;
varying vec2 vUv;
varying float vDepth;

vec3 acesFilm(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 col = texture2D(uPlate, vUv).rgb;
  // 轻微暖调 / 饱和 / 提亮
  col = mix(col, col * uTint, 0.22);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, 1.06);
  col = pow(max(col, 0.0), vec3(0.96));
  // 空气透视：远处（depth 小）向各幕环境色靠拢
  float haze = (1.0 - smoothstep(0.08, 0.55, vDepth)) * 0.105;
  col = mix(col, uHaze, haze);
  // 很慢的斜向暖光扫过画心
  float sweepCoord = vUv.x * 0.72 + vUv.y * 0.28;
  float sweep = 1.0 - smoothstep(0.0, 0.16, abs(sweepCoord - uSweep));
  col += vec3(1.0, 0.84, 0.62) * sweep * 0.018;
  float ray = vUv.x - 0.32 * vUv.y + 0.008 * sin(uTime * 0.24);
  float shafts = exp(-180.0 * pow(abs(ray - 0.19), 2.0))
               + 0.6 * exp(-650.0 * pow(abs(ray - 0.31), 2.0));
  col += vec3(1.0, 0.82, 0.53) * shafts * vUv.y * 0.034;
  // 细微纸纹颗粒
  float grain = hash21(floor(vUv * vec2(1400.0, 900.0)) + floor(uTime * 2.0));
  col += (grain - 0.5) * 0.012;
  // 暗角
  vec2 c = vUv - 0.5;
  float vig = 1.0 - smoothstep(0.34, 0.86, length(c * vec2(1.02, 1.0))) * uVignette;
  col *= vig;
  col = acesFilm(col * uExposure);

  // 展卷揭示（全在 WebGL 内）：未揭示区域是暖纸底，推进边缘带一道金线
  float diag = vUv.x * 0.62 + (1.0 - vUv.y) * 0.38;
  float edge = mix(-0.14, 1.16, uReveal);
  float visibleMask = 1.0 - smoothstep(edge - 0.16, edge, diag);
  float band = smoothstep(edge - 0.24, edge - 0.06, diag) * (1.0 - smoothstep(edge - 0.06, edge + 0.02, diag));
  vec3 paperCol = uPaper * (0.92 + 0.08 * hash21(floor(vUv * 700.0)));
  vec3 outCol = mix(paperCol, col, visibleMask);
  outCol += vec3(1.0, 0.78, 0.42) * band * 0.55 * (1.0 - step(0.999, uReveal));

  gl_FragColor = vec4(outCol, mix(visibleMask, 1.0, uReveal * uReveal));
  #include <colorspace_fragment>
}
`;

export interface StagePlateProps {
  plateTexture: THREE.Texture;
  depthTexture: THREE.Texture;
  plateW: number;
  plateH: number;
  orientation: 'landscape' | 'portrait';
  palette: HubPalette;
  revealRef: { current: number };
  foreground: boolean;
  quality: 'high' | 'medium';
}

export function StagePlate({
  plateTexture,
  depthTexture,
  plateW,
  plateH,
  orientation,
  palette,
  revealRef,
  quality,
  foreground,
}: StagePlateProps) {
  const segments = useMemo(() => (orientation === 'landscape' ? { x: 128, y: 72 } : { x: 72, y: 128 }), [orientation]);

  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1, segments.x, segments.y), [segments.x, segments.y]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const material = useMemo(() => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPlate: { value: plateTexture },
        uDepth: { value: depthTexture },
        uDepthAmp: { value: PLATE_DEPTH_AMP },
        uReveal: { value: revealRef.current },
        uSweep: { value: 0 },
        uTime: { value: 0 },
        uVignette: { value: quality === 'high' ? 1.0 : 0.75 },
        uExposure: { value: 1.08 },
        uHaze: { value: new THREE.Color(palette.haze) },
        uTint: { value: new THREE.Color(palette.tint) },
        uPaper: { value: new THREE.Color(palette.paper) },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: foreground,
      depthWrite: !foreground,
      depthTest: !foreground,
      toneMapped: false,
    });
    return mat;
  }, [plateTexture, depthTexture, palette, quality, revealRef, foreground]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const uniforms = material.uniforms;
    uniforms.uTime.value = t;
    uniforms.uSweep.value = ((t * 0.07) % 1.4) - 0.2;
    uniforms.uReveal.value = revealRef.current;
  });

  return (
    <mesh
      renderOrder={foreground ? 100 : -1}
      geometry={geometry}
      material={material}
      scale={[plateW, plateH, 1]}
      position={[0, 0, 0]}
    />
  );
}
