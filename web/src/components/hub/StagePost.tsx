import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';

/**
 * High 档后处理：仅 Bloom + Vignette。
 * 明确不做任何实时 DOF / 模糊，避免糊掉 2D 画心细节；暗角同时由画心 shader 兜底。
 */
export function StagePost() {
  return (
    <EffectComposer multisampling={0}>
      <Bloom mipmapBlur luminanceThreshold={0.7} luminanceSmoothing={0.26} intensity={0.52} radius={0.72} />
      <Vignette eskil={false} offset={0.3} darkness={0.5} />
    </EffectComposer>
  );
}
