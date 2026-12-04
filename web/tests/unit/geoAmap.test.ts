import { describe, expect, it } from 'vitest';
import { formatDistance, gcj02ToWgs84, haversineM, wgs84ToGcj02, walkMinutes } from '@/lib/geo';
import { amapNavigationUrl } from '@/lib/amap';

const SANFANG = { lat: 26.0853, lng: 119.2964 };

describe('geo utilities', () => {
  it('computes short distances in metres', () => {
    const d = haversineM(SANFANG, { lat: 26.0853, lng: 119.2974 });
    expect(d).toBeGreaterThan(90);
    expect(d).toBeLessThan(120);
  });

  it('round-trips WGS-84/GCJ-02 within a metre', () => {
    const gcj = wgs84ToGcj02(SANFANG);
    const back = gcj02ToWgs84(gcj);
    expect(back.lat).toBeCloseTo(SANFANG.lat, 4);
    expect(back.lng).toBeCloseTo(SANFANG.lng, 4);
    expect(gcj.lat).not.toBe(SANFANG.lat);
  });

  it('formats distance and walking time', () => {
    expect(formatDistance(37)).toBe('37 m');
    expect(formatDistance(2340)).toBe('2.3 km');
    expect(walkMinutes(2400)).toBe(32);
    expect(walkMinutes(10)).toBe(1);
  });
});

describe('amap deep link', () => {
  it('encodes GCJ-02 target, origin and mode', () => {
    const url = amapNavigationUrl(
      { lat: 26.0853, lng: 119.2964, name: '三坊七巷' },
      { lat: 26.0851, lng: 119.2961, name: '当前位置' },
      'walk',
    );
    expect(url).toContain('https://uri.amap.com/navigation?');
    expect(url).toContain('to=119.2964,26.0853,');
    expect(url).toContain(encodeURIComponent('三坊七巷'));
    expect(url).toContain('from=119.2961,26.0851,');
    expect(url).toContain('mode=walk');
    expect(url).toContain('coordinate=gaode');
    expect(url).toContain('callnative=1');
  });

  it('omits origin when none is known and supports bus mode', () => {
    const url = amapNavigationUrl({ lat: 26, lng: 119, name: '马尾船政' }, null, 'bus');
    expect(url).not.toContain('from=');
    expect(url).toContain('mode=bus');
  });
});