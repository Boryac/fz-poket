import { describe, expect, it } from 'vitest';
import { RARITY_FX, RARITY_ORDER } from '@/components/ui/rarityFx';

const SHAKE_RANK = { none: 0, sm: 1, md: 2, lg: 3 } as const;

describe('rarity feedback ladder', () => {
  it('every rarity has a complete feedback config', () => {
    for (const rarity of Object.keys(RARITY_FX) as Array<keyof typeof RARITY_FX>) {
      const fx = RARITY_FX[rarity];
      expect(fx.label).toBe(rarity);
      expect(fx.flip.stiffness).toBeGreaterThan(0);
      expect(fx.flip.damping).toBeGreaterThan(0);
      expect(fx.shockwave.colors.length).toBeGreaterThanOrEqual(fx.shockwave.rings);
      expect(fx.sparkCount).toBeGreaterThanOrEqual(0);
      expect(fx.chord).toBeGreaterThanOrEqual(1);
    }
  });

  it('escalates ring count, sparks, shake and chord by rarity', () => {
    const rarities = (Object.keys(RARITY_FX) as Array<keyof typeof RARITY_FX>).sort(
      (a, b) => RARITY_ORDER[a] - RARITY_ORDER[b],
    );
    for (let i = 1; i < rarities.length; i += 1) {
      const prev = RARITY_FX[rarities[i - 1]];
      const next = RARITY_FX[rarities[i]];
      expect(next.shockwave.rings).toBeGreaterThanOrEqual(prev.shockwave.rings);
      expect(next.sparkCount).toBeGreaterThanOrEqual(prev.sparkCount);
      expect(SHAKE_RANK[next.stageShake]).toBeGreaterThanOrEqual(SHAKE_RANK[prev.stageShake]);
      expect(next.chord).toBeGreaterThanOrEqual(prev.chord);
    }
  });

  it('N/R keep the reveal restrained', () => {
    expect(RARITY_FX.N.backGlow).toBeNull();
    expect(RARITY_FX.N.shockwave.rings).toBe(0);
    expect(RARITY_FX.R.screenFlash).toBe('none');
    expect(RARITY_FX.R.banner).toBe(false);
  });

  it('SSR/UR use the strong commercial presentation', () => {
    expect(RARITY_FX.SSR.screenFlash).toBe('hard');
    expect(RARITY_FX.SSR.spotlight).toBe('brief');
    expect(RARITY_FX.SSR.banner).toBe(true);
    expect(RARITY_FX.UR.screenFlash).toBe('hard');
    expect(RARITY_FX.UR.spotlight).toBe('full');
    expect(RARITY_FX.UR.shockwave.rings).toBe(3);
  });
});
