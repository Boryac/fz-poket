import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  HUB_STAGE_ACT1,
  PLATE_LANTERN_Z,
  anchorFor,
  anchorToWorld,
  type HubOrientation,
} from '@/data/hub';
import { useHubStore } from '@/stores/useHubStore';

/** 预烘的暖色光晕贴图（径向渐变），避免运行时后处理也能有扎实的灯晕。 */
function useGlowTexture(): THREE.CanvasTexture {
  const texture = useMemo(() => {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grad.addColorStop(0, 'rgba(255, 236, 190, 1)');
      grad.addColorStop(0.22, 'rgba(255, 190, 110, 0.78)');
      grad.addColorStop(0.55, 'rgba(255, 140, 60, 0.28)');
      grad.addColorStop(1, 'rgba(255, 120, 40, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

interface LanternMeshProps {
  position: [number, number, number];
  lit: boolean;
  phase: number;
  glowTexture: THREE.Texture;
}

function LanternMesh({ position, lit, phase, glowTexture }: LanternMeshProps) {
  const groupRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.SpriteMaterial>(null);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const group = groupRef.current;
    if (group) {
      group.rotation.z = Math.sin(t * 0.8 + phase) * 0.055;
      }
    if (glowRef.current) {
      const base = lit ? 0.92 : 0.52;
      const pulse = lit ? Math.sin(t * 1.7 + phase) * 0.06 : Math.sin(t * 0.9 + phase) * 0.03;
      glowRef.current.opacity = base + pulse;
    }
  });

  return (
    <group ref={groupRef} position={position}>
      {/* 灯身：朱红绢面，点亮时自发光 */}
      <mesh scale={[0.19, 0.24, 0.19]}>
        <sphereGeometry args={[1, 24, 18]} />
        <meshStandardMaterial
          color="#c64a2f"
          emissive="#ff8a3a"
          emissiveIntensity={lit ? 2.6 : 1.15}
          roughness={0.6}
          metalness={0.04}
        />
      </mesh>
      {/* 上下灯托 */}
      <mesh position={[0, 0.26, 0]}>
        <cylinderGeometry args={[0.075, 0.075, 0.045, 16]} />
        <meshStandardMaterial color="#33241a" roughness={0.8} />
      </mesh>
      <mesh position={[0, -0.26, 0]}>
        <cylinderGeometry args={[0.065, 0.065, 0.045, 16]} />
        <meshStandardMaterial color="#33241a" roughness={0.8} />
      </mesh>
      {/* 挂绳与流苏 */}
      <mesh position={[0, 0.44, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 0.3, 6]} />
        <meshStandardMaterial color="#2a1c12" roughness={0.9} />
      </mesh>
      <mesh position={[0, -0.41, 0]}>
        <cylinderGeometry args={[0.013, 0.013, 0.25, 8]} />
        <meshStandardMaterial color="#c23b2d" emissive="#7a1f16" emissiveIntensity={0.5} />
      </mesh>
      {/* 预烘光晕 */}
      <sprite position={[0, 0, 0.02]} scale={[1.55, 1.55, 1]}>
        <spriteMaterial
          ref={glowRef}
          map={glowTexture}
          color="#ffb45e"
          transparent
          opacity={lit ? 0.92 : 0.52}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

interface ParticleFieldProps {
  plateW: number;
  plateH: number;
  count: number;
  pixelRatio: number;
}

function ParticleField({ plateW, plateH, count, pixelRatio }: ParticleFieldProps) {
  const { geometry, material } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    // 确定性伪随机，避免每次挂载粒子分布跳动
    let seed = 20261217;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (rand() - 0.5) * plateW * 0.94;
      positions[i * 3 + 1] = (rand() - 0.5) * plateH * 0.8;
      positions[i * 3 + 2] = -0.15 + rand() * 1.25;
      seeds[i] = rand();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: 3.2 },
        uPixelRatio: { value: Math.min(pixelRatio, 1.5) },
        uColor: { value: new THREE.Color('#ffd49a') },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uSize;
        uniform float uPixelRatio;
        attribute float aSeed;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float cycle = fract(uTime * (0.035 + aSeed * 0.03) + aSeed * 9.7);
          p.y += (cycle - 0.5) * 2.3;
          p.x += sin(uTime * 0.21 + aSeed * 17.0) * 0.34;
          p.z += cos(uTime * 0.17 + aSeed * 11.0) * 0.22;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = uSize * (0.45 + aSeed * 0.9) * (18.0 / max(0.1, -mv.z)) * uPixelRatio;
          gl_Position = projectionMatrix * mv;
          float fade = smoothstep(0.0, 0.18, cycle) * (1.0 - smoothstep(0.82, 1.0, cycle));
          vAlpha = fade * (0.35 + 0.65 * aSeed);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float a = smoothstep(0.5, 0.0, d);
          a *= a;
          gl_FragColor = vec4(uColor, a * vAlpha * 0.8);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    return { geometry: geo, material: mat };
  }, [plateW, plateH, count, pixelRatio]);

  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}

export interface StagePropsProps {
  orientation: HubOrientation;
  plateW: number;
  plateH: number;
  quality: 'high' | 'medium';
  pixelRatio: number;
}

export function StageProps({ orientation, plateW, plateH, quality, pixelRatio }: StagePropsProps) {
  const glowTexture = useGlowTexture();
  const lanternsLit = useHubStore((s) => s.lanternsLit);
  const stage = HUB_STAGE_ACT1;

  const lanterns = useMemo(
    () =>
      stage.lanterns.map((def, index) => {
        const anchor = anchorFor(def.anchor, orientation);
        const [x, y] = anchorToWorld(anchor, plateW, plateH);
        return {
          id: def.id,
          position: [x, y, PLATE_LANTERN_Z] as [number, number, number],
          phase: 0.9 + index * 2.1,
        };
      }),
    [orientation, plateW, plateH],
  );

  return (
    <>
      {lanterns.map((lantern) => (
        <LanternMesh
          key={lantern.id}
          position={lantern.position}
          lit={lanternsLit.includes(lantern.id)}
          phase={lantern.phase}
          glowTexture={glowTexture}
        />
      ))}
      {quality === 'high' ? (
        <ParticleField plateW={plateW} plateH={plateH} count={120} pixelRatio={pixelRatio} />
      ) : (
        <ParticleField plateW={plateW} plateH={plateH} count={48} pixelRatio={Math.min(pixelRatio, 1.25)} />
      )}
    </>
  );
}
