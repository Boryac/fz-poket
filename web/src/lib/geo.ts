export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;
const PI = Math.PI;
const A = 6_378_245.0;
const EE = 0.006693421622965943;

function toRad(value: number): number {
  return (value * PI) / 180;
}

/** Great-circle distance in metres (works for GCJ-02 or WGS-84 pairs). */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)} km`;
}

export function walkMinutes(meters: number): number {
  return Math.max(1, Math.round(meters / 75));
}

export type TileCrs = 'wgs84' | 'gcj02';

/** Project a stored GCJ-02 POI onto the datum used by the raster tiles. */
export function poiToTile(point: LatLng, crs: TileCrs): LatLng {
  return crs === 'gcj02' ? point : gcj02ToWgs84(point);
}

/** Project a browser WGS-84 position onto the datum used by the raster tiles. */
export function wgsToTile(point: LatLng, crs: TileCrs): LatLng {
  return crs === 'gcj02' ? wgs84ToGcj02(point) : point;
}

/** Standard GCJ-02 → WGS-84 conversion for drawing Chinese POIs on OSM tiles. */
export function gcj02ToWgs84(point: LatLng): LatLng {
  if (outOfChina(point.lat, point.lng)) return point;
  const { lat: deltaLat, lng: deltaLng } = gcjDelta(point);
  return { lat: point.lat * 2 - (point.lat + deltaLat), lng: point.lng * 2 - (point.lng + deltaLng) };
}

/** WGS-84 → GCJ-02 (used for Amap links and engine check-in samples). */
export function wgs84ToGcj02(point: LatLng): LatLng {
  if (outOfChina(point.lat, point.lng)) return point;
  const { lat: deltaLat, lng: deltaLng } = gcjDelta(point);
  return { lat: point.lat + deltaLat, lng: point.lng + deltaLng };
}

/** Short alias used by the route page when converting one-off samples. */
export const toGcj = wgs84ToGcj02;

function gcjDelta(point: LatLng): LatLng {
  const dLat = transformLat(point.lng - 105, point.lat - 35);
  const dLng = transformLng(point.lng - 105, point.lat - 35);
  const radLat = toRad(point.lat);
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  return {
    lat: (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI),
    lng: (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * PI),
  };
}

function outOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  ret += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  ret += ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  ret += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  ret += ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return ret;
}
