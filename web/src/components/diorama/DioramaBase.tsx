import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ACT_PRESETS, useDioramaStore } from '@/stores/useDioramaStore';

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec2 vTrayXZ;
  varying float vWave;

  void main() {
    vUv = uv;
    vec3 pos = position;

    float w1 = sin(pos.x * 2.1 + uTime * 1.35) * 0.012;
    float w2 = cos(pos.y * 3.4 - uTime * 1.05 + pos.x * 0.9) * 0.008;
    pos.z += w1 + w2;
    vWave = w1 + w2;

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vTrayXZ = worldPos.xz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uWaterTint;
  varying vec2 vUv;
  varying vec2 vTrayXZ;
  varying float vWave;

  float octDist(vec2 p) {
    p = abs(p);
    return max(max(p.x, p.y), (p.x + p.y) * 0.70710678);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    float dOct = octDist(vTrayXZ);
    if (dOct > 5.14) discard;

    // Animated wave normal perturbation
    vec2 flowUv = vUv * vec2(10.0, 4.0) + vec2(uTime * 0.16, -uTime * 0.05);
    float n1 = noise(flowUv);
    float n2 = noise(flowUv * 2.3 - vec2(uTime * 0.22, uTime * 0.08));
    float ripple = (n1 * 0.6 + n2 * 0.4);

    // Deep Min River base blended with act-reactive tint
    vec3 deepColor = mix(vec3(0.04, 0.09, 0.13), uWaterTint * 0.55, 0.45);
    vec3 shallowColor = mix(vec3(0.11, 0.22, 0.27), uWaterTint, 0.65);

    // Edge depth gradient
    float bankDist = min(vUv.y, 1.0 - vUv.y);
    float shallowMask = 1.0 - smoothstep(0.04, 0.28, bankDist);
    vec3 col = mix(deepColor, shallowColor, shallowMask * 0.7 + ripple * 0.22);

    // Specular wave glints
    float spec = pow(clamp(ripple + vWave * 16.0, 0.0, 1.0), 5.0);
    col += mix(vec3(0.75, 0.85, 0.9), uWaterTint * 1.35, 0.6) * spec * 0.45;

    // Shoreline foam with organic noise wobble
    float foamEdge = bankDist + (n1 - 0.5) * 0.045;
    float foam = 1.0 - smoothstep(0.012, 0.065, foamEdge);
    col = mix(col, vec3(0.86, 0.9, 0.91), foam * 0.52);

    // Soft fade right at the octagonal rim
    float rimFade = 1.0 - smoothstep(4.96, 5.14, dOct);
    float bankFade = smoothstep(0.0, 0.025, bankDist);
    float alpha = clamp(rimFade * bankFade * 0.92, 0.0, 1.0);

    gl_FragColor = vec4(col, alpha);
  }
`;

export function DioramaBase() {
  const groupRef = useRef<THREE.Group>(null);
  const activeAct = useDioramaStore((s) => s.activeAct);

  const targetTint = useMemo(() => new THREE.Color(ACT_PRESETS[activeAct].waterTint), [activeAct]);

  const waterMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: WATER_VERTEX_SHADER,
        fragmentShader: WATER_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uWaterTint: { value: new THREE.Color(ACT_PRESETS[1].waterTint) },
        },
      }),
    [],
  );

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t * 0.7) * 0.035;
    }
    waterMaterial.uniforms.uTime.value = t;
    const currentTint = waterMaterial.uniforms.uWaterTint.value as THREE.Color;
    currentTint.lerp(targetTint, Math.min(1, delta * 2.5));
  });

  return (
    <group ref={groupRef}>
      {/* Octagonal black-lacquer outer tray */}
      <mesh position={[0, -0.24, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[5.5, 5.78, 0.48, 8]} />
        <meshStandardMaterial color="#111419" roughness={0.3} metalness={0.48} />
      </mesh>

      {/* Recessed ink-stone diorama ground */}
      <mesh position={[0, -0.015, 0]} receiveShadow>
        <cylinderGeometry args={[5.18, 5.18, 0.05, 8]} />
        <meshStandardMaterial color="#1b2128" roughness={0.85} metalness={0.08} />
      </mesh>

      {/* Outer gold lacquer rim */}
      <mesh position={[0, 0.018, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[5.42, 0.042, 8, 8]} />
        <meshStandardMaterial color="#d4a84f" roughness={0.28} metalness={0.86} />
      </mesh>

      {/* Inner fine gold inlay */}
      <mesh position={[0, 0.014, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <torusGeometry args={[5.16, 0.016, 6, 8]} />
        <meshStandardMaterial color="#b88d3a" roughness={0.35} metalness={0.8} />
      </mesh>

      {/* Diagonal Min River custom GLSL water */}
      <mesh
        position={[0, 0.016, 0.15]}
        rotation={[-Math.PI / 2, 0, -0.42]}
        material={waterMaterial}
        receiveShadow
      >
        <planeGeometry args={[10.8, 2.35, 64, 24]} />
      </mesh>
    </group>
  );
}
