import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Html, useGLTF } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import gsap from 'gsap';
import * as THREE from 'three';

const DRACO_DECODER_URL = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';
const CLAY_COLOR = new THREE.Color('#8ba1a8');

const headProbeCache = new Map<string, boolean>();
const headProbeInFlight = new Map<string, Promise<boolean>>();

function probeModelUrl(url: string): Promise<boolean> {
  if (headProbeCache.has(url)) {
    return Promise.resolve(headProbeCache.get(url)!);
  }
  const existing = headProbeInFlight.get(url);
  if (existing) return existing;

  const promise = fetch(url, { method: 'HEAD' })
    .then((res) => {
      const contentType = res.headers.get('content-type') ?? '';
      // Vite SPA fallback returns 200 text/html for missing static files
      const valid = res.ok && !contentType.includes('text/html');
      headProbeCache.set(url, valid);
      headProbeInFlight.delete(url);
      return valid;
    })
    .catch(() => {
      headProbeCache.set(url, false);
      headProbeInFlight.delete(url);
      return false;
    });

  headProbeInFlight.set(url, promise);
  return promise;
}

interface ErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class ModelErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    // Fallback rendered seamlessly
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function GltfLandmark({ url, targetScale }: { url: string; targetScale: number }) {
  const { scene } = useGLTF(url, DRACO_DECODER_URL);

  const normalized = useMemo(() => {
    const cloned = scene.clone(true);
    cloned.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => m.clone());
        } else if (obj.material) {
          obj.material = obj.material.clone();
        }
      }
    });

    const box = new THREE.Box3().setFromObject(cloned);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const s = targetScale / maxDim;

    cloned.scale.setScalar(s);
    cloned.position.set(-center.x * s, -box.min.y * s, -center.z * s);
    return cloned;
  }, [scene, targetScale]);

  return <primitive object={normalized} />;
}

interface SavedMaterialState {
  color: THREE.Color;
  emissiveIntensity: number;
  roughness: number;
  metalness: number;
}

const RING_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform float uProgress;
  varying vec2 vUv;

  void main() {
    if (uProgress <= 0.001 || uProgress >= 0.999) discard;
    vec2 centered = vUv * 2.0 - 1.0;
    float dist = length(centered);
    float radius = mix(0.08, 0.95, uProgress);
    float thickness = mix(0.12, 0.03, uProgress);
    float ring = 1.0 - smoothstep(0.0, thickness, abs(dist - radius));
    float fade = (1.0 - uProgress) * (1.0 - smoothstep(0.85, 1.0, dist));
    vec3 gold = vec3(0.95, 0.76, 0.34);
    gl_FragColor = vec4(gold, ring * fade * 0.9);
  }
`;

export interface SmartLandmarkModelProps {
  url: string;
  targetScale: number;
  position: [number, number, number];
  rotation?: [number, number, number];
  isAwakened: boolean;
  fallback: ReactNode;
  onClick?: () => void;
  onHover?: (hovered: boolean) => void;
  label?: string;
  subtitle?: string;
  showLabel?: boolean;
}

export function SmartLandmarkModel({
  url,
  targetScale,
  position,
  rotation = [0, 0, 0],
  isAwakened,
  fallback,
  onClick,
  onHover,
  label,
  subtitle,
  showLabel = false,
}: SmartLandmarkModelProps) {
  const [glbAvailable, setGlbAvailable] = useState<boolean>(() => headProbeCache.get(url) ?? false);
  const hoverGroupRef = useRef<THREE.Group>(null);
  const contentRef = useRef<THREE.Group>(null);
  const savedMaterialsRef = useRef<Map<THREE.Material, SavedMaterialState>>(new Map());
  const prevAwakenedRef = useRef<boolean>(isAwakened);

  const ringMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX_SHADER,
        fragmentShader: RING_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uProgress: { value: 0 },
        },
      }),
    [],
  );

  useEffect(() => {
    let active = true;
    probeModelUrl(url).then((ok) => {
      if (active) setGlbAvailable(ok);
    });
    return () => {
      active = false;
    };
  }, [url]);

  // Capture original material states and apply 素模 → 漆金显色 transitions
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root) return;

    const savedMap = savedMaterialsRef.current;
    const activeTweens: gsap.core.Tween[] = [];

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshStandardMaterial && !savedMap.has(mat)) {
          savedMap.set(mat, {
            color: mat.color.clone(),
            emissiveIntensity: mat.emissiveIntensity,
            roughness: mat.roughness,
            metalness: mat.metalness,
          });
        }
      }
    });

    const justAwakened = !prevAwakenedRef.current && isAwakened;
    prevAwakenedRef.current = isAwakened;

    savedMap.forEach((orig, mat) => {
      if (!(mat instanceof THREE.MeshStandardMaterial)) return;
      gsap.killTweensOf(mat.color);
      gsap.killTweensOf(mat);

      if (!isAwakened) {
        mat.color.copy(CLAY_COLOR);
        mat.emissiveIntensity = 0;
        mat.roughness = 0.88;
        mat.metalness = 0.05;
      } else if (justAwakened) {
        activeTweens.push(
          gsap.to(mat.color, {
            r: orig.color.r,
            g: orig.color.g,
            b: orig.color.b,
            duration: 1.2,
            ease: 'power2.out',
          }),
          gsap.to(mat, {
            emissiveIntensity: orig.emissiveIntensity,
            roughness: orig.roughness,
            metalness: orig.metalness,
            duration: 1.2,
            ease: 'power2.out',
          }),
        );
      } else {
        mat.color.copy(orig.color);
        mat.emissiveIntensity = orig.emissiveIntensity;
        mat.roughness = orig.roughness;
        mat.metalness = orig.metalness;
      }
    });

    if (justAwakened) {
      gsap.killTweensOf(ringMaterial.uniforms.uProgress);
      ringMaterial.uniforms.uProgress.value = 0.01;
      activeTweens.push(
        gsap.to(ringMaterial.uniforms.uProgress, {
          value: 1,
          duration: 1.2,
          ease: 'power2.out',
        }),
      );
    }

    return () => {
      for (const tw of activeTweens) tw.kill();
    };
  }, [isAwakened, glbAvailable, ringMaterial]);

  useEffect(() => {
    const hoverTarget = hoverGroupRef.current;
    return () => {
      if (hoverTarget) gsap.killTweensOf(hoverTarget.position);
      gsap.killTweensOf(ringMaterial.uniforms.uProgress);
    };
  }, [ringMaterial]);

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
    onHover?.(true);
    if (hoverGroupRef.current) {
      gsap.killTweensOf(hoverGroupRef.current.position);
      gsap.to(hoverGroupRef.current.position, {
        y: 0.14,
        duration: 0.28,
        ease: 'power2.out',
      });
    }
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    document.body.style.cursor = 'auto';
    onHover?.(false);
    if (hoverGroupRef.current) {
      gsap.killTweensOf(hoverGroupRef.current.position);
      gsap.to(hoverGroupRef.current.position, {
        y: 0,
        duration: 0.35,
        ease: 'power2.out',
      });
    }
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onClick?.();
  };

  const labelY = Math.max(1.5, targetScale * 0.85 + 0.55);

  return (
    <group position={position} rotation={rotation}>
      {/* Expanding golden awakening wave on the ground */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.032, 0]}
        material={ringMaterial}
        raycast={() => null}
      >
        <planeGeometry args={[targetScale * 2.4, targetScale * 2.4]} />
      </mesh>

      <group
        ref={hoverGroupRef}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <group ref={contentRef}>
          {glbAvailable ? (
            <ModelErrorBoundary fallback={fallback}>
              <Suspense fallback={fallback}>
                <GltfLandmark url={url} targetScale={targetScale} />
              </Suspense>
            </ModelErrorBoundary>
          ) : (
            fallback
          )}
        </group>

        {showLabel && label && (
          <Html position={[0, labelY, 0]} center distanceFactor={10} style={{ pointerEvents: 'none' }}>
            <div
              style={{
                background: 'rgba(13, 17, 23, 0.86)',
                border: '1px solid rgba(212, 168, 79, 0.42)',
                borderRadius: '4px',
                padding: '5px 10px',
                color: '#f3efe6',
                whiteSpace: 'nowrap',
                textAlign: 'center',
                boxShadow: '0 4px 16px rgba(0, 0, 0, 0.45)',
                backdropFilter: 'blur(6px)',
              }}
            >
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                }}
              >
                {label}
              </div>
              {subtitle && (
                <div
                  style={{
                    fontSize: '10px',
                    color: 'rgba(212, 168, 79, 0.85)',
                    marginTop: '1px',
                    letterSpacing: '0.04em',
                  }}
                >
                  {subtitle}
                </div>
              )}
            </div>
          </Html>
        )}
      </group>
    </group>
  );
}
