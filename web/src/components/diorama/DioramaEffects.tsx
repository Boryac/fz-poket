import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Bloom, ChromaticAberration, EffectComposer, Vignette } from '@react-three/postprocessing';
import gsap from 'gsap';
import * as THREE from 'three';
import { LANDMARK_META, useDioramaStore, type ActNumber } from '@/stores/useDioramaStore';

const PARTICLE_COUNT = 110;

interface ActParticleStyle {
  primary: string;
  secondary: string;
  speedY: number;
  swirl: number;
  size: number;
  opacity: number;
  focusOrigin?: [number, number, number];
  spread: number;
  minY: number;
  maxY: number;
}

function getParticleStyle(act: ActNumber): ActParticleStyle {
  const act5Pos = LANDMARK_META.find((l) => l.act === 5)?.position ?? [0.4, 0, 1.6];

  switch (act) {
    case 1:
      return {
        primary: '#f8f4e8',
        secondary: '#f0c45a',
        speedY: 0.16,
        swirl: 0.35,
        size: 0.11,
        opacity: 0.78,
        spread: 4.5,
        minY: 0.15,
        maxY: 3.0,
      };
    case 2:
      return {
        primary: '#ffe2aa',
        secondary: '#d4b47c',
        speedY: 0.09,
        swirl: 0.2,
        size: 0.08,
        opacity: 0.55,
        spread: 4.4,
        minY: 0.2,
        maxY: 2.6,
      };
    case 3:
      return {
        primary: '#f2dfb2',
        secondary: '#bfa97e',
        speedY: 0.08,
        swirl: 0.18,
        size: 0.08,
        opacity: 0.5,
        spread: 4.4,
        minY: 0.25,
        maxY: 2.8,
      };
    case 4:
      return {
        primary: '#8cb4bc',
        secondary: '#5b7b84',
        speedY: 0.05,
        swirl: 0.28,
        size: 0.24,
        opacity: 0.36,
        spread: 4.2,
        minY: 0.08,
        maxY: 1.5,
      };
    case 5:
      return {
        primary: '#ffe6cc',
        secondary: '#f7c994',
        speedY: 0.24,
        swirl: 0.15,
        size: 0.15,
        opacity: 0.52,
        focusOrigin: act5Pos,
        spread: 1.35,
        minY: 0.45,
        maxY: 2.5,
      };
  }
}

function createSoftParticleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function DioramaEffects() {
  const activeAct = useDioramaStore((s) => s.activeAct);
  const quality = useDioramaStore((s) => s.quality);
  const transitionPulse = useDioramaStore((s) => s.transitionPulse);

  const pointsRef = useRef<THREE.Points>(null);
  const chromaOffset = useMemo(() => new THREE.Vector2(0, 0), []);
  const spriteTexture = useMemo(() => createSoftParticleTexture(), []);

  useEffect(() => {
    return () => {
      spriteTexture?.dispose();
    };
  }, [spriteTexture]);

  const style = useMemo(() => getParticleStyle(activeAct), [activeAct]);

  const { geometry, seeds } = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const colors = new Float32Array(PARTICLE_COUNT * 3);
    const seedArr = new Float32Array(PARTICLE_COUNT * 3);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const angle = ((i * 137.5) % 360) * (Math.PI / 180);
      const radius = Math.sqrt((i + 0.5) / PARTICLE_COUNT);
      seedArr[i3] = angle;
      seedArr[i3 + 1] = radius;
      seedArr[i3 + 2] = (i % 17) / 17;

      positions[i3] = Math.cos(angle) * radius * 4.2;
      positions[i3 + 1] = 0.2 + ((i * 0.37) % 2.4);
      positions[i3 + 2] = Math.sin(angle) * radius * 4.2;
    }

    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return { geometry: geom, seeds: seedArr };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  // Update particle colors and initial spread when act changes
  useEffect(() => {
    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = geometry.getAttribute('color') as THREE.BufferAttribute;
    const c1 = new THREE.Color(style.primary);
    const c2 = new THREE.Color(style.secondary);
    const ox = style.focusOrigin?.[0] ?? 0;
    const oz = style.focusOrigin?.[2] ?? 0;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const angle = seeds[i3];
      const radius = seeds[i3 + 1];
      const mixRatio = seeds[i3 + 2];

      posAttr.array[i3] = ox + Math.cos(angle) * radius * style.spread;
      posAttr.array[i3 + 1] = style.minY + mixRatio * (style.maxY - style.minY);
      posAttr.array[i3 + 2] = oz + Math.sin(angle) * radius * style.spread;

      const c = mixRatio > 0.55 ? c2 : c1;
      colAttr.array[i3] = c.r;
      colAttr.array[i3 + 1] = c.g;
      colAttr.array[i3 + 2] = c.b;
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }, [geometry, seeds, style]);

  // Pulse ChromaticAberration on transitionPulse change
  useEffect(() => {
    if (transitionPulse <= 0) return;
    gsap.killTweensOf(chromaOffset);
    chromaOffset.set(0.004, 0.004);
    gsap.to(chromaOffset, {
      x: 0,
      y: 0,
      duration: 0.35,
      ease: 'power2.out',
    });
    return () => {
      gsap.killTweensOf(chromaOffset);
    };
  }, [transitionPulse, chromaOffset]);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.elapsedTime;
    const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const ox = style.focusOrigin?.[0] ?? 0;
    const oz = style.focusOrigin?.[2] ?? 0;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const phase = seeds[i3];
      let x = arr[i3];
      let y = arr[i3 + 1] + style.speedY * dt;
      let z = arr[i3 + 2];

      x += Math.cos(t * 0.6 + phase) * style.swirl * dt;
      z += Math.sin(t * 0.55 + phase) * style.swirl * dt;

      if (y > style.maxY) {
        y = style.minY;
        const r = seeds[i3 + 1];
        x = ox + Math.cos(phase + t * 0.1) * r * style.spread;
        z = oz + Math.sin(phase + t * 0.1) * r * style.spread;
      }

      arr[i3] = x;
      arr[i3 + 1] = y;
      arr[i3 + 2] = z;
    }
    posAttr.needsUpdate = true;
  });

  return (
    <>
      <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
        <pointsMaterial
          size={style.size}
          map={spriteTexture ?? undefined}
          vertexColors
          transparent
          opacity={style.opacity}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          sizeAttenuation
        />
      </points>

      {quality === 'high' && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur luminanceThreshold={1.1} intensity={0.85} />
          <Vignette eskil={false} offset={0.2} darkness={0.65} />
          <ChromaticAberration
            offset={chromaOffset}
            radialModulation={false}
            modulationOffset={0.15}
          />
        </EffectComposer>
      )}
    </>
  );
}
