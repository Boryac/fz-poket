import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { playSfx } from '@/lib/dioramaAudio';
import { LANDMARK_META, useDioramaStore, type ActNumber, type LandmarkMeta } from '@/stores/useDioramaStore';
import { SmartLandmarkModel } from './SmartLandmarkModel';

function SanfangQixiangFallback() {
  const wallRef = useRef<THREE.InstancedMesh>(null);
  const ridgeRef = useRef<THREE.InstancedMesh>(null);

  const wallTransforms = useMemo(
    () => [
      { pos: [-0.55, 0.24, -0.55] as const, rotY: 0 },
      { pos: [0.55, 0.24, -0.55] as const, rotY: 0 },
      { pos: [-0.55, 0.24, -1.05] as const, rotY: 0 },
      { pos: [0.55, 0.24, -1.05] as const, rotY: 0 },
      { pos: [-0.28, 0.24, -1.45] as const, rotY: Math.PI / 2 },
      { pos: [0.28, 0.24, -1.45] as const, rotY: Math.PI / 2 },
    ],
    [],
  );

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    wallTransforms.forEach((t, idx) => {
      if (wallRef.current) {
        dummy.position.set(t.pos[0], t.pos[1], t.pos[2]);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wallRef.current.setMatrixAt(idx, dummy.matrix);
      }
      if (ridgeRef.current) {
        dummy.position.set(t.pos[0], t.pos[1] + 0.26, t.pos[2]);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ridgeRef.current.setMatrixAt(idx, dummy.matrix);
      }
    });
    if (wallRef.current) wallRef.current.instanceMatrix.needsUpdate = true;
    if (ridgeRef.current) ridgeRef.current.instanceMatrix.needsUpdate = true;
  }, [wallTransforms]);

  return (
    <group>
      {/* Stone plinth */}
      <mesh position={[0, 0.03, -0.5]} receiveShadow>
        <boxGeometry args={[2.1, 0.06, 2.3]} />
        <meshStandardMaterial color="#343a42" roughness={0.85} />
      </mesh>

      {/* Paifang 4 pillars */}
      {([-0.68, -0.28, 0.28, 0.68] as const).map((x, i) => (
        <mesh key={i} position={[x, 0.56, 0.28]} castShadow receiveShadow>
          <cylinderGeometry args={[0.04, 0.045, 1.06, 8]} />
          <meshStandardMaterial color="#2f231e" roughness={0.65} />
        </mesh>
      ))}

      {/* Paifang main beam & plaque */}
      <mesh position={[0, 0.88, 0.28]} castShadow>
        <boxGeometry args={[1.62, 0.1, 0.12]} />
        <meshStandardMaterial color="#3a2a22" roughness={0.6} />
      </mesh>
      <mesh position={[0, 1.02, 0.31]} castShadow>
        <boxGeometry args={[0.42, 0.16, 0.06]} />
        <meshStandardMaterial color="#c89b45" roughness={0.35} metalness={0.65} />
      </mesh>

      {/* Paifang upturned eaves */}
      <mesh position={[0, 1.14, 0.28]} castShadow>
        <boxGeometry args={[1.74, 0.09, 0.3]} />
        <meshStandardMaterial color="#242932" roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.24, 0.28]} castShadow>
        <boxGeometry args={[0.82, 0.09, 0.26]} />
        <meshStandardMaterial color="#1f242c" roughness={0.7} />
      </mesh>

      {/* 4 bright crimson lanterns */}
      {([-0.48, -0.16, 0.16, 0.48] as const).map((x, i) => (
        <mesh key={i} position={[x, 0.74, 0.34]}>
          <sphereGeometry args={[0.055, 12, 10]} />
          <meshStandardMaterial
            color="#ff3322"
            emissive="#ff2a1a"
            emissiveIntensity={2.8}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* InstancedMesh white-wall / dark-tile saddle walls */}
      <instancedMesh ref={wallRef} args={[undefined, undefined, wallTransforms.length]} castShadow receiveShadow>
        <boxGeometry args={[0.1, 0.46, 0.44]} />
        <meshStandardMaterial color="#e8e3d9" roughness={0.82} />
      </instancedMesh>
      <instancedMesh ref={ridgeRef} args={[undefined, undefined, wallTransforms.length]} castShadow>
        <boxGeometry args={[0.14, 0.08, 0.48]} />
        <meshStandardMaterial color="#2a2f37" roughness={0.75} />
      </instancedMesh>

      {/* Heart-shaped banyan silhouette */}
      <group position={[0.92, 0, 0.05]}>
        <mesh position={[0, 0.3, 0]} castShadow>
          <cylinderGeometry args={[0.05, 0.09, 0.6, 8]} />
          <meshStandardMaterial color="#3d2e24" roughness={0.9} />
        </mesh>
        <mesh position={[-0.14, 0.68, 0]} rotation={[0, 0, 0.25]} scale={[1.0, 1.15, 0.85]} castShadow>
          <sphereGeometry args={[0.25, 14, 12]} />
          <meshStandardMaterial color="#2e4d36" roughness={0.85} />
        </mesh>
        <mesh position={[0.14, 0.68, 0]} rotation={[0, 0, -0.25]} scale={[1.0, 1.15, 0.85]} castShadow>
          <sphereGeometry args={[0.25, 14, 12]} />
          <meshStandardMaterial color="#35593e" roughness={0.85} />
        </mesh>
      </group>
    </group>
  );
}

function ShangxiahangFallback() {
  return (
    <group>
      {/* Stone arch bridge */}
      <group position={[-0.35, 0.04, 0.35]} rotation={[0, 0.35, 0]}>
        <mesh position={[0, 0.02, 0]} rotation={[0, 0, 0]} castShadow receiveShadow>
          <torusGeometry args={[0.48, 0.075, 8, 18, Math.PI]} />
          <meshStandardMaterial color="#7d8289" roughness={0.82} />
        </mesh>
        <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.08, 0.06, 0.28]} />
          <meshStandardMaterial color="#8c9198" roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.57, 0.12]} castShadow>
          <boxGeometry args={[1.08, 0.08, 0.03]} />
          <meshStandardMaterial color="#6d7279" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.57, -0.12]} castShadow>
          <boxGeometry args={[1.08, 0.08, 0.03]} />
          <meshStandardMaterial color="#6d7279" roughness={0.85} />
        </mesh>
      </group>

      {/* Arcade colonnade */}
      <group position={[0.38, 0, -0.25]}>
        <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.15, 0.84, 0.62]} />
          <meshStandardMaterial color="#d2c6b2" roughness={0.78} />
        </mesh>
        {/* Colonnade pillars */}
        {([-0.46, -0.16, 0.16, 0.46] as const).map((x, i) => (
          <mesh key={i} position={[x, 0.24, 0.34]} castShadow>
            <boxGeometry args={[0.07, 0.48, 0.07]} />
            <meshStandardMaterial color="#bfb29d" roughness={0.8} />
          </mesh>
        ))}
        {/* Pitched roof */}
        <mesh position={[0, 0.92, 0]} castShadow>
          <boxGeometry args={[1.26, 0.14, 0.74]} />
          <meshStandardMaterial color="#2a3038" roughness={0.72} />
        </mesh>
        {/* Warm amber signposts */}
        {([-0.32, 0.32] as const).map((x, i) => (
          <mesh key={i} position={[x, 0.46, 0.42]}>
            <boxGeometry args={[0.07, 0.28, 0.03]} />
            <meshStandardMaterial
              color="#ffb44c"
              emissive="#ff9f2e"
              emissiveIntensity={1.8}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function YantaishanFallback() {
  return (
    <group>
      {/* Raised green hill */}
      <mesh position={[0, 0.14, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.92, 1.18, 0.28, 16]} />
        <meshStandardMaterial color="#455f43" roughness={0.9} />
      </mesh>
      <mesh position={[0.06, 0.3, -0.05]} receiveShadow castShadow>
        <cylinderGeometry args={[0.66, 0.85, 0.14, 14]} />
        <meshStandardMaterial color="#4e6a4b" roughness={0.9} />
      </mesh>

      {/* Red-brick colonial villa */}
      <group position={[0, 0.37, 0]}>
        <mesh position={[0, 0.34, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.92, 0.68, 0.66]} />
          <meshStandardMaterial color="#9e4335" roughness={0.78} />
        </mesh>
        {/* White veranda columns */}
        {([-0.36, -0.12, 0.12, 0.36] as const).map((x, i) => (
          <mesh key={i} position={[x, 0.32, 0.36]} castShadow>
            <cylinderGeometry args={[0.028, 0.028, 0.64, 8]} />
            <meshStandardMaterial color="#ece7dc" roughness={0.7} />
          </mesh>
        ))}
        {/* Veranda balcony */}
        <mesh position={[0, 0.34, 0.36]} castShadow>
          <boxGeometry args={[0.9, 0.05, 0.14]} />
          <meshStandardMaterial color="#e5dfd3" roughness={0.72} />
        </mesh>
        {/* Hipped dark roof */}
        <mesh position={[0, 0.78, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
          <coneGeometry args={[0.74, 0.3, 4]} />
          <meshStandardMaterial color="#2b3139" roughness={0.72} />
        </mesh>
        {/* Warm window accents */}
        {([-0.24, 0.24] as const).map((x, i) => (
          <mesh key={i} position={[x, 0.48, 0.335]}>
            <planeGeometry args={[0.14, 0.18]} />
            <meshStandardMaterial
              color="#f6cf7d"
              emissive="#f2b84b"
              emissiveIntensity={1.2}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function WutaFallback() {
  const tiers = [
    { y: 0.2, r: 0.44, h: 0.4, eave: 0.54 },
    { y: 0.56, r: 0.39, h: 0.34, eave: 0.48 },
    { y: 0.88, r: 0.34, h: 0.3, eave: 0.42 },
    { y: 1.16, r: 0.29, h: 0.27, eave: 0.36 },
    { y: 1.42, r: 0.24, h: 0.24, eave: 0.31 },
    { y: 1.65, r: 0.2, h: 0.22, eave: 0.26 },
    { y: 1.86, r: 0.16, h: 0.2, eave: 0.22 },
  ];

  return (
    <group>
      {/* Stone pedestal */}
      <mesh position={[0, 0.05, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.64, 0.72, 0.1, 8]} />
        <meshStandardMaterial color="#343940" roughness={0.85} />
      </mesh>

      {/* 7-story octagonal dark stone pagoda */}
      {tiers.map((tier, idx) => (
        <group key={idx} position={[0, tier.y, 0]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[tier.r * 0.94, tier.r, tier.h, 8]} />
            <meshStandardMaterial color="#252930" roughness={0.82} />
          </mesh>
          <mesh position={[0, tier.h * 0.48, 0]} castShadow>
            <cylinderGeometry args={[tier.eave * 0.78, tier.eave, 0.07, 8]} />
            <meshStandardMaterial color="#1a1e24" roughness={0.78} />
          </mesh>
        </group>
      ))}

      {/* Bronze finial */}
      <mesh position={[0, 2.12, 0]} castShadow>
        <coneGeometry args={[0.06, 0.3, 8]} />
        <meshStandardMaterial color="#c49a47" roughness={0.35} metalness={0.75} />
      </mesh>

      {/* Miniature stone table & inkstone at base */}
      <group position={[0.68, 0, 0.42]}>
        <mesh position={[0, 0.11, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.2, 0.16, 0.22, 12]} />
          <meshStandardMaterial color="#6d747c" roughness={0.82} />
        </mesh>
        <mesh position={[0, 0.23, 0]} castShadow>
          <boxGeometry args={[0.16, 0.03, 0.11]} />
          <meshStandardMaterial color="#171a1f" roughness={0.25} metalness={0.2} />
        </mesh>
        <mesh position={[-0.26, 0.07, 0.06]} castShadow>
          <cylinderGeometry args={[0.065, 0.065, 0.14, 10]} />
          <meshStandardMaterial color="#6d747c" roughness={0.82} />
        </mesh>
        <mesh position={[0.26, 0.07, -0.06]} castShadow>
          <cylinderGeometry args={[0.065, 0.065, 0.14, 10]} />
          <meshStandardMaterial color="#6d747c" roughness={0.82} />
        </mesh>
      </group>
    </group>
  );
}

function ZhongzhouShopFallback() {
  return (
    <group>
      {/* River island shoal */}
      <mesh position={[0, 0.05, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[0.88, 1.05, 0.1, 12]} />
        <meshStandardMaterial color="#6e6a5d" roughness={0.9} />
      </mesh>

      {/* Shop building */}
      <group position={[0, 0.1, 0]}>
        <mesh position={[0, 0.34, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.86, 0.68, 0.66]} />
          <meshStandardMaterial color="#dcd0bc" roughness={0.78} />
        </mesh>
        {/* Pitched roof */}
        <mesh position={[0, 0.76, 0]} castShadow>
          <boxGeometry args={[0.96, 0.16, 0.76]} />
          <meshStandardMaterial color="#313740" roughness={0.72} />
        </mesh>
        {/* Shop awning */}
        <mesh position={[0, 0.42, 0.38]} rotation={[0.25, 0, 0]} castShadow>
          <boxGeometry args={[0.78, 0.04, 0.2]} />
          <meshStandardMaterial color="#b94b39" roughness={0.75} />
        </mesh>
        {/* Glowing warm-orange display window */}
        <mesh position={[0, 0.22, 0.335]}>
          <planeGeometry args={[0.56, 0.28]} />
          <meshStandardMaterial
            color="#ffa047"
            emissive="#ff8a2b"
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

function renderFallbackForAct(act: ActNumber) {
  switch (act) {
    case 1:
      return <SanfangQixiangFallback />;
    case 2:
      return <ShangxiahangFallback />;
    case 3:
      return <YantaishanFallback />;
    case 4:
      return <WutaFallback />;
    case 5:
      return <ZhongzhouShopFallback />;
  }
}

export function FuzhouDiorama() {
  const mode = useDioramaStore((s) => s.mode);
  const unlockedActs = useDioramaStore((s) => s.unlockedActs);
  const hoveredLandmark = useDioramaStore((s) => s.hoveredLandmark);
  const setHoveredLandmark = useDioramaStore((s) => s.setHoveredLandmark);
  const setFocusTarget = useDioramaStore((s) => s.setFocusTarget);
  const triggerTransitionPulse = useDioramaStore((s) => s.triggerTransitionPulse);

  const navTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const handleLandmarkClick = (lm: LandmarkMeta) => {
    if (mode !== 'hub') return;

    playSfx('camera_swoosh');
    triggerTransitionPulse();
    setFocusTarget({ position: lm.focusPos, target: lm.focusTarget });

    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
    }
    navTimerRef.current = window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('diorama:navigate', { detail: { route: lm.route } }),
      );
    }, 600);
  };

  return (
    <group>
      {LANDMARK_META.map((lm) => {
        const isAwakened = unlockedActs.includes(lm.act);
        const isHovered = hoveredLandmark === lm.id;

        return (
          <SmartLandmarkModel
            key={lm.id}
            url={lm.modelUrl}
            targetScale={lm.targetScale}
            position={lm.position}
            isAwakened={isAwakened}
            fallback={renderFallbackForAct(lm.act)}
            label={lm.name}
            subtitle={lm.subtitle}
            showLabel={mode === 'hub' && isHovered}
            onHover={(hovered) => {
              if (mode === 'hub') {
                setHoveredLandmark(hovered ? lm.id : null);
              }
            }}
            onClick={() => handleLandmarkClick(lm)}
          />
        );
      })}
    </group>
  );
}
