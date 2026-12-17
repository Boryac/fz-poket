// gsap 只在围栏驻留动效（FenceAmbience）与开包奖励动效（PackRewardFX）里用到，
// 且都由用户进入点位/触发奖励后才执行。动态导入后首屏入口不再携带 gsap（约 240KB raw），
// 落地页空闲时预取，进入点位时直接命中缓存。
let promise: Promise<typeof import('gsap').gsap> | null = null;

export function loadGsap() {
  if (!promise) promise = import('gsap').then((m) => m.gsap);
  return promise;
}

/** 落地页空闲时预取，不阻塞首屏。 */
export function prefetchGsap() {
  void loadGsap();
}
