import { type ComponentRef, useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import gsap from 'gsap';
import {
  ACT_PRESETS,
  LANDMARK_META,
  useDioramaStore,
} from '@/stores/useDioramaStore';
import {
  playSfx,
  startAmbient,
  unlockAudio,
} from '@/lib/dioramaAudio';

const COOL_INK_LIGHT = {
  sunPos: [6, 12, -5] as [number, number, number],
  sunColor: '#9fb4c7',
  sunIntensity: 0.85,
  ambientColor: '#4e606e',
  ambientIntensity: 0.55,
  fogColor: '#131920',
  fogDensity: 0.042,
};

const HUB_OVERVIEW = {
  position: [0, 7.6, 10.8] as [number, number, number],
  target: [0, 0.35, 0] as [number, number, number],
  fov: 42,
};

export function CameraAndLightRig() {
  const { camera } = useThree();

  const mode = useDioramaStore((s) => s.mode);
  const activeAct = useDioramaStore((s) => s.activeAct);
  const introPlaying = useDioramaStore((s) => s.introPlaying);
  const introRequestSeq = useDioramaStore((s) => s.introRequestSeq);
  const focusTarget = useDioramaStore((s) => s.focusTarget);
  const unlockAct = useDioramaStore((s) => s.unlockAct);
  const triggerTransitionPulse = useDioramaStore((s) => s.triggerTransitionPulse);
  const finishIntroSequence = useDioramaStore((s) => s.finishIntroSequence);

  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const fogRef = useRef<THREE.FogExp2>(null);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  const lookAtRef = useRef(new THREE.Vector3(0, 0.5, 0));
  const shakeRef = useRef({ x: 0, y: 0, z: 0 });
  const introAngleRef = useRef(0.4);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const lastIntroSeqRef = useRef(0);
  const prevActRef = useRef(activeAct);
  const prevModeRef = useRef(mode);

  const killAllTweens = () => {
    if (timelineRef.current) {
      timelineRef.current.kill();
      timelineRef.current = null;
    }
    gsap.killTweensOf(camera);
    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(lookAtRef.current);
    gsap.killTweensOf(shakeRef.current);
    if (dirLightRef.current) {
      gsap.killTweensOf(dirLightRef.current);
      gsap.killTweensOf(dirLightRef.current.position);
      gsap.killTweensOf(dirLightRef.current.color);
    }
    if (ambientRef.current) {
      gsap.killTweensOf(ambientRef.current);
      gsap.killTweensOf(ambientRef.current.color);
    }
    if (fogRef.current) {
      gsap.killTweensOf(fogRef.current);
      gsap.killTweensOf(fogRef.current.color);
    }
    if (controlsRef.current) {
      gsap.killTweensOf(controlsRef.current.target);
    }
  };

  // Cleanup all GSAP animations on unmount
  useEffect(() => {
    return () => {
      killAllTweens();
    };
  }, []);

  // Helper to smoothly tween lighting & fog to an ActPreset
  const tweenLightingToPreset = (
    act: keyof typeof ACT_PRESETS,
    duration: number,
    ease: string,
    tl?: gsap.core.Timeline,
    positionAt?: number,
  ) => {
    const preset = ACT_PRESETS[act];
    const targetSunColor = new THREE.Color(preset.sunColor);
    const targetAmbColor = new THREE.Color(preset.ambientColor);
    const targetFogColor = new THREE.Color(preset.fogColor);

    const add = (target: gsap.TweenTarget, vars: gsap.TweenVars) => {
      if (tl && positionAt !== undefined) {
        tl.to(target, { ...vars, duration, ease }, positionAt);
      } else {
        gsap.to(target, { ...vars, duration, ease });
      }
    };

    if (dirLightRef.current) {
      add(dirLightRef.current.position, {
        x: preset.sunPos[0],
        y: preset.sunPos[1],
        z: preset.sunPos[2],
      });
      add(dirLightRef.current, { intensity: preset.sunIntensity });
      add(dirLightRef.current.color, {
        r: targetSunColor.r,
        g: targetSunColor.g,
        b: targetSunColor.b,
      });
    }
    if (ambientRef.current) {
      add(ambientRef.current, { intensity: preset.ambientIntensity });
      add(ambientRef.current.color, {
        r: targetAmbColor.r,
        g: targetAmbColor.g,
        b: targetAmbColor.b,
      });
    }
    if (fogRef.current) {
      add(fogRef.current, { density: preset.fogDensity });
      add(fogRef.current.color, {
        r: targetFogColor.r,
        g: targetFogColor.g,
        b: targetFogColor.b,
      });
    }
  };

  // Trigger 2.6s intro sequence when introRequestSeq increments
  useEffect(() => {
    if (introRequestSeq <= 0 || introRequestSeq === lastIntroSeqRef.current) {
      return;
    }
    lastIntroSeqRef.current = introRequestSeq;
    killAllTweens();

    const persp = camera as THREE.PerspectiveCamera;
    const act1 = ACT_PRESETS[1];
    const paifang = LANDMARK_META[0];
    const paifangPos = paifang ? paifang.position : [-2.4, 0, 2.0];

    // Reset to cool ink lighting at start of intro
    if (dirLightRef.current) {
      dirLightRef.current.position.set(...COOL_INK_LIGHT.sunPos);
      dirLightRef.current.color.set(COOL_INK_LIGHT.sunColor);
      dirLightRef.current.intensity = COOL_INK_LIGHT.sunIntensity;
    }
    if (ambientRef.current) {
      ambientRef.current.color.set(COOL_INK_LIGHT.ambientColor);
      ambientRef.current.intensity = COOL_INK_LIGHT.ambientIntensity;
    }
    if (fogRef.current) {
      fogRef.current.color.set(COOL_INK_LIGHT.fogColor);
      fogRef.current.density = COOL_INK_LIGHT.fogDensity;
    }

    shakeRef.current = { x: 0, y: 0, z: 0 };

    const startPos = camera.position.clone();
    const swoopMid = new THREE.Vector3(
      paifangPos[0] * 0.85 - 1.2,
      3.4,
      paifangPos[2] + 3.2,
    );
    const swoopLow = new THREE.Vector3(
      paifangPos[0] + 0.9,
      2.1,
      paifangPos[2] + 2.3,
    );
    const endPos = new THREE.Vector3(...act1.position);
    const curve = new THREE.CatmullRomCurve3([startPos, swoopMid, swoopLow, endPos]);

    const lookMid = new THREE.Vector3(paifangPos[0], 1.1, paifangPos[2]);
    const lookEnd = new THREE.Vector3(...act1.target);
    const lookCurve = new THREE.CatmullRomCurve3([
      lookAtRef.current.clone(),
      lookMid,
      lookEnd,
    ]);

    const progress = { t: 0 };
    const tl = gsap.timeline({
      onComplete: () => {
        shakeRef.current = { x: 0, y: 0, z: 0 };
        timelineRef.current = null;
        finishIntroSequence();
      },
    });
    timelineRef.current = tl;

    // 0.0s: audio + unlock Act 1 + widen FOV 45 -> 62 + curved swoop
    tl.call(
      () => {
        unlockAudio();
        playSfx('intro_whoosh');
        startAmbient();
        unlockAct(1);
        playSfx('lantern_ignite');
      },
      [],
      0,
    );

    if ('fov' in persp) {
      persp.fov = 45;
      persp.updateProjectionMatrix();
      tl.to(
        persp,
        {
          fov: 62,
          duration: 1.15,
          ease: 'power2.out',
          onUpdate: () => persp.updateProjectionMatrix(),
        },
        0,
      );
    }

    tl.to(
      progress,
      {
        t: 1,
        duration: 2.6,
        ease: 'power2.inOut',
        onUpdate: () => {
          curve.getPoint(progress.t, camera.position);
          lookCurve.getPoint(progress.t, lookAtRef.current);
        },
      },
      0,
    );

    // 1.4s: transition pulse, brief 0.15s subtle camera shake, cool ink -> Act 1 warm sunset red
    tl.call(() => triggerTransitionPulse(), [], 1.4);
    tl.to(
      shakeRef.current,
      {
        x: 0.075,
        y: 0.055,
        duration: 0.0375,
        yoyo: true,
        repeat: 3,
        ease: 'sine.inOut',
      },
      1.4,
    );
    tl.set(shakeRef.current, { x: 0, y: 0, z: 0 }, 1.55);

    tweenLightingToPreset(1, 1.2, 'power2.inOut', tl, 1.4);

    // 2.6s settle FOV to 42 at ACT_PRESETS[1] framing
    if ('fov' in persp) {
      tl.to(
        persp,
        {
          fov: 42,
          duration: 1.1,
          ease: 'power2.inOut',
          onUpdate: () => persp.updateProjectionMatrix(),
        },
        1.5,
      );
    }

    return () => {
      if (timelineRef.current === tl) {
        tl.kill();
        timelineRef.current = null;
      }
    };
  }, [introRequestSeq]);

  // Act change & mode transitions in 'story', 'background', or 'hub'
  useEffect(() => {
    const prevAct = prevActRef.current;
    const prevMode = prevModeRef.current;
    prevActRef.current = activeAct;
    prevModeRef.current = mode;

    if (introPlaying) return;

    if (mode === 'intro') {
      killAllTweens();
      const persp = camera as THREE.PerspectiveCamera;
      if ('fov' in persp && persp.fov !== 45) {
        persp.fov = 45;
        persp.updateProjectionMatrix();
      }
      if (dirLightRef.current) {
        dirLightRef.current.position.set(...COOL_INK_LIGHT.sunPos);
        dirLightRef.current.color.set(COOL_INK_LIGHT.sunColor);
        dirLightRef.current.intensity = COOL_INK_LIGHT.sunIntensity;
      }
      if (ambientRef.current) {
        ambientRef.current.color.set(COOL_INK_LIGHT.ambientColor);
        ambientRef.current.intensity = COOL_INK_LIGHT.ambientIntensity;
      }
      if (fogRef.current) {
        fogRef.current.color.set(COOL_INK_LIGHT.fogColor);
        fogRef.current.density = COOL_INK_LIGHT.fogDensity;
      }
      return;
    }

    if (mode === 'hub') {
      killAllTweens();
      const persp = camera as THREE.PerspectiveCamera;
      gsap.to(camera.position, {
        x: HUB_OVERVIEW.position[0],
        y: HUB_OVERVIEW.position[1],
        z: HUB_OVERVIEW.position[2],
        duration: 1.2,
        ease: 'power3.inOut',
      });
      gsap.to(lookAtRef.current, {
        x: HUB_OVERVIEW.target[0],
        y: HUB_OVERVIEW.target[1],
        z: HUB_OVERVIEW.target[2],
        duration: 1.2,
        ease: 'power3.inOut',
        onUpdate: () => {
          if (controlsRef.current) {
            controlsRef.current.target.copy(lookAtRef.current);
            controlsRef.current.update();
          }
        },
      });
      if ('fov' in persp) {
        gsap.to(persp, {
          fov: HUB_OVERVIEW.fov,
          duration: 1.2,
          ease: 'power3.inOut',
          onUpdate: () => persp.updateProjectionMatrix(),
        });
      }
      tweenLightingToPreset(activeAct, 1.2, 'power3.inOut');
      return;
    }

    // mode === 'story' or mode === 'background'
    if (mode === 'story' || mode === 'background') {
      if (prevAct !== activeAct || prevMode === 'intro' || prevMode === 'hub') {
        if (prevAct !== activeAct) {
          playSfx('camera_swoosh');
        }
        killAllTweens();

        const preset = ACT_PRESETS[activeAct];
        const persp = camera as THREE.PerspectiveCamera;

        gsap.to(camera.position, {
          x: preset.position[0],
          y: preset.position[1],
          z: preset.position[2],
          duration: 1.5,
          ease: 'power3.inOut',
        });
        gsap.to(lookAtRef.current, {
          x: preset.target[0],
          y: preset.target[1],
          z: preset.target[2],
          duration: 1.5,
          ease: 'power3.inOut',
        });
        if ('fov' in persp) {
          gsap.to(persp, {
            fov: preset.fov,
            duration: 1.5,
            ease: 'power3.inOut',
            onUpdate: () => persp.updateProjectionMatrix(),
          });
        }
        tweenLightingToPreset(activeAct, 1.5, 'power3.inOut');
      }
    }
  }, [activeAct, mode, introPlaying]);

  // Focus target push-in (0.55s power2.out)
  useEffect(() => {
    if (!focusTarget || introPlaying) return;

    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(lookAtRef.current);
    if (controlsRef.current) {
      gsap.killTweensOf(controlsRef.current.target);
    }

    gsap.to(camera.position, {
      x: focusTarget.position[0],
      y: focusTarget.position[1],
      z: focusTarget.position[2],
      duration: 0.55,
      ease: 'power2.out',
    });
    gsap.to(lookAtRef.current, {
      x: focusTarget.target[0],
      y: focusTarget.target[1],
      z: focusTarget.target[2],
      duration: 0.55,
      ease: 'power2.out',
      onUpdate: () => {
        if (controlsRef.current) {
          controlsRef.current.target.copy(lookAtRef.current);
        }
      },
    });
  }, [focusTarget, introPlaying, camera]);

  // Per-frame camera update
  useFrame((_, delta) => {
    if (mode === 'intro' && !introPlaying) {
      introAngleRef.current += delta * 0.11;
      const radius = 12.2;
      camera.position.set(
        Math.cos(introAngleRef.current) * radius,
        9.4,
        Math.sin(introAngleRef.current) * radius,
      );
      lookAtRef.current.set(0, 0.45, 0);
      camera.lookAt(lookAtRef.current);
      return;
    }

    if (mode !== 'hub') {
      camera.lookAt(
        lookAtRef.current.x + shakeRef.current.x,
        lookAtRef.current.y + shakeRef.current.y,
        lookAtRef.current.z + shakeRef.current.z,
      );
    }
  });

  return (
    <>
      <ambientLight
        ref={ambientRef}
        color={COOL_INK_LIGHT.ambientColor}
        intensity={COOL_INK_LIGHT.ambientIntensity}
      />
      <directionalLight
        ref={dirLightRef}
        castShadow
        position={COOL_INK_LIGHT.sunPos}
        color={COOL_INK_LIGHT.sunColor}
        intensity={COOL_INK_LIGHT.sunIntensity}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={0.5}
        shadow-camera-far={35}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0005}
      />
      <fogExp2
        ref={fogRef}
        attach="fog"
        args={[COOL_INK_LIGHT.fogColor, COOL_INK_LIGHT.fogDensity]}
      />
      {mode === 'hub' && (
        <OrbitControls
          ref={controlsRef}
          enabled={mode === 'hub' && !focusTarget}
          enableDamping
          dampingFactor={0.07}
          enablePan={false}
          minPolarAngle={0.25}
          maxPolarAngle={Math.PI / 2.25}
          minDistance={5}
          maxDistance={16}
        />
      )}
    </>
  );
}
