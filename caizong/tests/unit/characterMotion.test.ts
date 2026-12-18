import { describe, expect, it } from 'vitest';
import { keyPose, pathTo } from '../../src/game/characterMotion';

const a = { x: 0.2, y: 0.75, width: 0.2 };
const b = { x: 0.75, y: 0.8, width: 0.25 };

describe('菜总的落脚点与步幅', () => {
  it('动作在原地切换时保持落脚点', () => {
    expect(pathTo(a, a, 16 / 9, 0, false)).toMatchObject({ moving: false, step: 0, mark: a });
    expect(new Set(Object.values(keyPose)).size).toBe(16);
  });

  it('散步的距离、步幅和身体大小不依赖设备帧率', () => {
    const elapsed = [0, 15, 100, 960, 2400, 4050, 4200, 8000];
    const paths = elapsed.map((t) => pathTo(a, b, 16 / 9, t, true));
    expect(paths[0].mark).toEqual(a);
    expect(paths[6]).toMatchObject({ moving: false, mark: b });
    expect(paths[7]).toEqual(paths[6]);
    for (let i = 1; i < paths.length; i++) {
      expect(paths[i].step).toBeGreaterThanOrEqual(paths[i - 1].step);
      expect(paths[i].mark.width).toBeGreaterThanOrEqual(paths[i - 1].mark.width);
    }
    expect(pathTo(b, a, 16 / 9, 1100, true).flip).toBe(true);
  });

  it('按画框实际比例判断走向', () => {
    const c = { ...b, y: 0.3 };
    expect(pathTo(a, c, 9 / 16, 300, false)).toMatchObject({ side: false, back: true });
    expect(pathTo(a, c, 16 / 9, 300, false).side).toBe(true);
  });
});
