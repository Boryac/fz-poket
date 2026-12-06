import { describe, expect, it } from 'vitest';
import { computeFanLayout } from '@/lib/packLayout';

const CARD_W = 196;
const CARD_H = 261;

function expectInsideStage(stageW: number, stageH: number, count: number) {
  const slots = computeFanLayout(stageW, stageH, count, CARD_W, CARD_H);
  expect(slots).toHaveLength(count);
  for (const slot of slots) {
    const halfW = (CARD_W * slot.s) / 2;
    const halfH = (CARD_H * slot.s) / 2;
    expect(Math.abs(slot.x) + halfW).toBeLessThanOrEqual(stageW / 2 + 2);
    expect(Math.abs(slot.y) + halfH).toBeLessThanOrEqual(stageH / 2 + 2);
  }
  return slots;
}

describe('pack reveal fan layout', () => {
  it('fits 5 cards on a 390×844 phone', () => {
    const slots = expectInsideStage(390, 844, 5);
    expect(new Set(slots.map((slot) => `${slot.x},${slot.y}`)).size).toBe(5);
  });

  it('fits 5 cards on a 844×390 landscape phone', () => {
    expectInsideStage(844, 390, 5);
  });

  it('fits 5 cards on a 1440×900 desktop', () => {
    expectInsideStage(1440, 900, 5);
  });

  it('handles short packs (3 cards)', () => {
    expectInsideStage(390, 844, 3);
    expectInsideStage(1440, 900, 3);
  });
});
