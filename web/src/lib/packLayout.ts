export interface FanSlot {
  /** 相对舞台中心的水平偏移（px）。 */
  x: number;
  /** 相对舞台中心的垂直偏移（px）。 */
  y: number;
  /** 3D 深度（px），用于分层。 */
  z: number;
  /** Z 轴旋转（deg）。 */
  rz: number;
  /** 相对基础卡宽的缩放。 */
  s: number;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// 5 卡竖屏网格：两列三行，最高一张居中，视觉上接近 prism 的 2×3 陈列。
const PORTRAIT_GRID_5: Array<[number, number, number]> = [
  [-1, -1, -4],
  [1, -1, 4],
  [0, 0, 0],
  [-1, 1, 3],
  [1, 1, -3],
];
const PORTRAIT_GRID_4: Array<[number, number, number]> = [
  [-1, -1, -3],
  [1, -1, 3],
  [-1, 1, 2],
  [1, 1, -2],
];

function portraitGrid(count: number): Array<[number, number, number]> {
  if (count >= 5) return PORTRAIT_GRID_5;
  if (count === 4) return PORTRAIT_GRID_4;
  if (count === 3) return [[-1, -1, -3], [1, -1, 3], [0, 1, 0]];
  if (count === 2) return [[-1, 0, -2], [1, 0, 2]];
  return [[0, 0, 0]];
}


/**
 * 计算揭示阶段的卡牌落位。
 *
 * 横屏：以舞台中心为原点的扇形，卡片沿 x 轴展开、轻微下沉和外倾；
 * 竖屏：按 2 列网格排布，避免 5 张卡在 390px 屏幕上被裁切。
 *
 * 返回的坐标是“相对舞台中心”的 translate 值；`s` 是整体 scale。
 */
export function computeFanLayout(
  stageW: number,
  stageH: number,
  count: number,
  cardW: number,
  cardH: number,
): FanSlot[] {
  if (count <= 0 || stageW <= 0 || stageH <= 0) return [];

  if (stageH > stageW * 1.15) {
    if (count <= 2) {
      const gap = 8;
      const targetW = Math.min((stageW - 20) / count - gap, cardW);
      const s = clamp(targetW / cardW, 0.38, 1);
      const step = targetW + gap;
      const center = (count - 1) / 2;
      return Array.from({ length: count }, (_, index) => ({
        x: (index - center) * step,
        y: 0,
        z: 0,
        rz: (index - center) * 2,
        s,
      }));
    }

    const rows = count >= 5 ? 3 : 2;
    const gap = 10;
    const targetW = Math.min(
      (stageW - 30) / 2,
      (stageH - 120) / (rows * (cardH / cardW) + (rows - 1) * 0.08),
      cardW,
    );
    const s = clamp(targetW / cardW, 0.38, 1);
    const cardHpx = targetW * (cardH / cardW);
    const rowStep = rows === 3 ? cardHpx + gap : (cardHpx + gap) / 2;
    const colStep = targetW / 2 + 7;
    const grid = portraitGrid(count);

    return Array.from({ length: count }, (_, index) => {
      const cell = grid[index] ?? [0, 0, 0];
      return {
        x: cell[0] * colStep,
        y: -12 + cell[1] * rowStep,
        z: cell[0] || cell[1] ? 0 : 42,
        rz: cell[2],
        s,
      };
    });
  }

  const s = clamp((stageW - 48) / (cardW * (1 + (count - 1) * 0.92)), 0.58, 1);
  const scaledW = cardW * s;
  const idealStep = Math.min(scaledW * 1.08, (stageW - 40 - scaledW) / Math.max(1, count - 1));
  const step = Math.max(30, idealStep);
  const center = (count - 1) / 2;

  return Array.from({ length: count }, (_, index) => {
    const offset = index - center;
    return {
      x: offset * step,
      y: 8 + Math.abs(offset) * 10,
      z: Math.round(-Math.abs(offset) * 2),
      rz: offset * 5,
      s,
    };
  });
}
