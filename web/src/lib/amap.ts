import type { LatLng } from './geo';

export type AmapMode = 'walk' | 'bus' | 'car' | 'ride';

export interface AmapTarget extends LatLng {
  name: string;
}

/**
 * Build an Amap URI navigation deep link.
 * Coordinates are expected in GCJ-02 (the app stores POIs in GCJ-02).
 */
export function amapNavigationUrl(to: AmapTarget, from?: AmapTarget | null, mode: AmapMode = 'walk'): string {
  const params: string[] = [];
  if (from) params.push(`from=${from.lng},${from.lat},${encodeURIComponent(from.name)}`);
  params.push(`to=${to.lng},${to.lat},${encodeURIComponent(to.name)}`);
  params.push(`mode=${mode}`, 'policy=0', 'src=fzpoket', 'coordinate=gaode', 'callnative=1');
  return `https://uri.amap.com/navigation?${params.join('&')}`;
}