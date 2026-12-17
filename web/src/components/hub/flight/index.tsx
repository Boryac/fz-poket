import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as T from 'three';
import { STAGE_CAM_DIST, STAGE_CAM_FOV, STAGE_PLATE_OVERSCAN } from '@/data/hub';
import { Alley } from './Alley';
import { Egret } from './Egret';

const SCROLL_Z = -26;
const { lerp, smootherstep: ease } = T.MathUtils;

function Roller({ height }: { height: number }) {
  return <>
    <mesh>
      <cylinderGeometry args={[0.079, 0.079, height + 0.38, 16]} />
      <meshStandardMaterial color="#662919" roughness={0.52} />
    </mesh>
    {[-1, 1].map(sign => <group key={sign} position-y={sign * (height / 2 + 0.16)}>
      <mesh>
        <cylinderGeometry args={[0.106, 0.106, 0.23, 16]} />
        <meshStandardMaterial color="#ffbf58" metalness={0.26} />
      </mesh>
      <mesh position-y={sign * 0.13}>
        <cylinderGeometry args={[0.072, 0.072, 0.12, 16]} />
        <meshStandardMaterial color="#782f14" />
      </mesh>
    </group>)}
  </>;
}

function Scroll({ time, width, height, portrait }: {
  time: { current: number }; width: number; height: number; portrait: boolean;
}) {
  const cloth = useRef<T.Mesh>(null);
  const left = useRef<T.Group>(null);
  const right = useRef<T.Group>(null);
  const frame = useRef<T.Group>(null);
  const sheet = useMemo(() => new T.ShaderMaterial({
    uniforms: { image: { value: null }, uReveal: { value: 0 }, ready: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uReveal;
      void main(){
        vUv=uv;
        vec3 p=position;
        p.z+=.09*sin(uv.x*6.28318)*sin(uv.y*3.14159)*(1.-uReveal);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D image;
      uniform float uReveal;
      uniform float ready;
      void main(){
        float edge=uReveal*.56;
        float d=abs(vUv.x-.5);
        if (d>edge) discard;
        vec3 ink=texture2D(image,vUv).rgb;
        vec3 silk=vec3(1.,.75,.4);
        vec3 color=mix(silk,ink,smoothstep(0.,.14,edge-d)*ready);
        color+=vec3(1.35,.75,.4)*exp(-abs(edge-d)*48.)*(1.-smoothstep(.87,1.,uReveal));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  }), []);
  useEffect(() => () => sheet.dispose(), [sheet]);
  useEffect(() => {
    let active = true;
    const url = '/assets/story/bg/act1-bg-' + (portrait ? 'portrait' : 'landscape') + '.webp';
    const tex = new T.TextureLoader().load(url, (map) => {
      if (!active) return;
      map.colorSpace = T.SRGBColorSpace;
      sheet.uniforms.image.value = map;
      sheet.uniforms.ready.value = 1;
    });
    return () => { active = false; tex.dispose(); };
  }, [sheet, portrait]);
  useFrame(() => {
    const t = time.current;
    const opening = ease(t, 5.28, 7.82);
    const extent = 0.082 + (width / 2 + 0.066 - 0.082) * opening;
    sheet.uniforms.uReveal.value = (extent - 0.064) / (width * 0.56) + ease(t, 7.8, 9.1) * 0.27;
    cloth.current!.visible = opening > 0;
    left.current!.position.x = -extent;
    right.current!.position.x = extent;
    frame.current!.scale.x = Math.min(1, 2 * extent / width);
    frame.current!.visible = opening > 0;
  });
  return <group position-z={SCROLL_Z}>
    <mesh ref={cloth} material={sheet}>
      <planeGeometry args={[width, height, 48, 24]} />
    </mesh>
    <group ref={frame}>
      <mesh position-z={-0.134}>
        <planeGeometry args={[width, height + 0.2]} />
        <meshBasicMaterial color="#91461c" fog={false} />
      </mesh>
      {[-1, 1].map(sign => <mesh key={sign} position={[0, sign * (height / 2 + 0.024), 0]}>
        <planeGeometry args={[width, 0.043]} />
        <meshBasicMaterial color="#ffc460" fog={false} />
      </mesh>)}
    </group>
    <group ref={left}><Roller height={height} /></group>
    <group ref={right}><Roller height={height} /></group>
  </group>;
}

export function Flight({ onFinish }: { onFinish: () => void }) {
  const time = useRef(0);
  const bird = useRef<T.Group>(null);
  const camera = useThree(state => state.camera) as T.PerspectiveCamera;
  const aspect = useThree(state => state.size.width / Math.max(1, state.size.height));
  const portrait = aspect < 1;
  const width = portrait ? 3.78 : 6.1;
  const height = portrait ? width * 16 / 9 : width * 9 / 16;
  const scratch = useMemo(() => new T.Vector3(), []);
  useLayoutEffect(() => {
    return () => {
      camera.position.set(0, 0, STAGE_CAM_DIST);
      camera.lookAt(0, 0, 0);
      camera.fov = STAGE_CAM_FOV;
      camera.updateProjectionMatrix();
    };
  }, [camera]);

  useFrame((_, dt) => {
    if (time.current >= 9.25) return;
    const t = time.current = Math.min(time.current + Math.min(0.1, dt), 9.25);
    const chase = ease(t, 0, 3.35);
    const pov = ease(t, 3.36, 5.25);
    const rise = ease(t, 3.70, 5.44);
    const dive = ease(t, 2.2, 6.18);
    const fov = (portrait ? 62 : 44) + 6 * Math.sin(dive * Math.PI);
    const end = SCROLL_Z + Math.min(height, width / aspect) / (2 * Math.tan(fov * Math.PI / 360) * STAGE_PLATE_OVERSCAN);
    const orbit = 1.36 * (1 - chase);
    const radius = portrait ? 4.55 + 1.12 * chase : 2.68 + 0.24 * chase;
    const bob = Math.sin(t * 1.62) * 0.18 * (1 - dive);
    const x = -Math.sin(t * 1.27) * 0.55 * (1 - dive);
    const y = 2.75 - 2.75 * dive + bob;
    const z = 13.5 - t * 4.6;
    bird.current!.visible = t < 5.7;
    bird.current!.position.set(x + 2.7 * rise, y + 3.8 * rise, z);
    bird.current!.rotation.set(0.073 * Math.cos(t * 1.62) + 0.55 * Math.sin(rise * Math.PI),
      0.15 * Math.cos(t * 1.27) - 0.78 * rise, 0.18 * Math.sin(t * 1.27) - 0.63 * rise);
    // Hermite approach preserves the incoming speed, without overshooting the painting.
    const phase = Math.max(0, (t - 5.28) / (9.25 - 5.28));
    const approach = phase * phase * (3 - 2 * phase);
    const start = 13.5 - 5.28 * 4.6;
    const forward = lerp(start, end, approach) - 4.6 * (9.25 - 5.28) * phase * (1 - phase) ** 2;
    const eyeZ = lerp(z + Math.cos(orbit) * radius, z, pov);
    camera.position.set(
      x + Math.sin(orbit) * radius,
      y + (0.26 + chase * 0.69) * (1 - pov),
      phase > 0 ? forward : eyeZ,
    );
    scratch.set(x - 0.17 * (1 - chase), y + 0.08 - 0.08 * pov, lerp(z - 0.085, SCROLL_Z, pov));
    camera.lookAt(scratch);
    camera.rotateZ((0.05 * Math.sin(t * 1.59) + 0.062 * Math.sin(dive * Math.PI)) * (1 - pov));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    if (t >= 9.25) onFinish();
  }, -1);
  return <>
    <fogExp2 attach="fog" args={['#ab8590', 0.046]} />
    <hemisphereLight args={['#d1deff', '#d3aca2', 1.7]} />
    <directionalLight position={[-3, 5, -4]} color="#ffdb9f" intensity={2.15} />
    <directionalLight position={[4, 2, 5]} color="#a4cbff" intensity={0.73} />
    <Alley />
    <group ref={bird}><Egret time={time} /></group>
    <Scroll time={time} width={width} height={height} portrait={portrait} />
  </>;
}
