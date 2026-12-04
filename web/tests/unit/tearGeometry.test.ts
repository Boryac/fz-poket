import { describe, expect, it } from 'vitest';
import { area, centroid, cwCorners, nearBorder, perim, ribbon, snapBorder } from '@/vendor/openpack/pack';

// openpack 撕包几何工具（VB 默认 300×554）行为回归。
describe('tear geometry', () => {
  it('area: 10×10 正方形 = 100（有符号面积绝对值）', () => {
    const poly = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(Math.abs(area(poly))).toBeCloseTo(100, 5);
  });

  it('centroid 居中于正方形', () => {
    const poly = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    const c = centroid(poly);
    expect(c.x).toBeCloseTo(5, 5);
    expect(c.y).toBeCloseTo(5, 5);
  });

  it('perim: 四边参数 s ∈ [0,4)', () => {
    expect(perim({ x: 150, y: 0 })).toBeCloseTo(0.5, 5); // top → 0..1
    expect(perim({ x: 300, y: 277 })).toBeCloseTo(1.5, 2); // right → 1..2
    expect(perim({ x: 150, y: 554 })).toBeCloseTo(2.5, 5); // bottom → 2..3
    expect(perim({ x: 0, y: 277 })).toBeCloseTo(3.5, 2); // left → 3..4
  });

  it('snapBorder: 最近边吸附', () => {
    expect(snapBorder({ x: 150, y: 5 })).toEqual({ x: 150, y: 0 });
    expect(snapBorder({ x: 295, y: 100 })).toEqual({ x: 300, y: 100 });
    expect(snapBorder({ x: 150, y: 550 })).toEqual({ x: 150, y: 554 });
    expect(snapBorder({ x: 4, y: 100 })).toEqual({ x: 0, y: 100 });
  });

  it('nearBorder: 12u 内为真', () => {
    expect(nearBorder({ x: 5, y: 100 })).toBe(true);
    expect(nearBorder({ x: 150, y: 100 })).toBe(false);
  });

  it('cwCorners: 两参数之间只含右上角', () => {
    const corners = cwCorners(0.2, 1.8);
    expect(corners).toHaveLength(1);
    expect(corners[0]).toMatchObject({ s: 1, x: 300, y: 0 });
  });

  it('ribbon: 尖端捏合（末点宽度收敛）', () => {
    const pts = [
      { x: 100, y: 100 },
      { x: 200, y: 104 },
      { x: 240, y: 110 },
    ];
    const poly = ribbon(pts, 10);
    expect(poly).not.toBeNull();
    // 前 n 个点右侧、后 n 个点左侧；末点两侧应重合（捏合）
    const n = pts.length;
    const lastRight = poly![n - 1];
    const lastLeft = poly![n];
    const d = Math.hypot(lastRight.x - lastLeft.x, lastRight.y - lastLeft.y);
    expect(d).toBeLessThan(0.75);
  });
});