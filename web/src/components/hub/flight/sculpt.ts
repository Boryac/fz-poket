import * as T from 'three';

export type Point = [number, number, number];

// Static surfaces on each joint share a single vertex-colour draw call.
export class Sculpt {
  private positions: number[] = [];
  private colors: number[] = [];
  private triangles: number[] = [];
  private color = new T.Color();

  point(p: Point, tint: string, intensity = 1) {
    const c = this.color.set(tint);
    this.colors.push(c.r * intensity, c.g * intensity, c.b * intensity);
    this.positions.push(...p);
    return this.positions.length / 3 - 1;
  }

  quad(i: number, j: number, k: number, l: number) {
    this.triangles.push(i, j, k, i, k, l);
  }

  face(a: Point, b: Point, c: Point, d: Point, tint: string, top = 1, bottom = top) {
    this.quad(this.point(a, tint, top), this.point(b, tint, top), this.point(c, tint, bottom), this.point(d, tint, bottom));
  }

  // An elliptical profile can be tapered and bent along the local longitudinal axis.
  profile(color: string, rings: [Point, number, number][], sides = 12) {
    let prev = -1;
    for (const [[x, y, z], width, height] of rings) {
      const start = this.positions.length / 3;
      for (let i = 0; i < sides; ++i) {
        const a = i * Math.PI * 2 / sides;
        this.point([x + width * Math.cos(a), y + height * Math.sin(a), z], color, 0.88 + Math.sin(a) * 0.12);
      }
      if (prev !== -1) {
        for (let i = 0; i < sides; ++i) {
          const j = (i + 1) % sides;
          this.quad(prev + i, prev + j, start + j, start + i);
        }
      }
      prev = start;
    }
  }

  oval([x, y, z]: Point, [w, h, l]: Point, tint: string, n = 10) {
    const rings: [Point, number, number][] = [];
    for (let k = 0; k <= n; ++k) {
      const angle = k * Math.PI / n;
      rings.push([[x, y, z - l * Math.cos(angle)], w * Math.sin(angle), h * Math.sin(angle)]);
    }
    this.profile(tint, rings, n);
  }

  geometry() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.triangles);
    geo.computeVertexNormals();
    return geo;
  }
}
