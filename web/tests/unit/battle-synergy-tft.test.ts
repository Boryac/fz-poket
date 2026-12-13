import { describe, expect, it } from 'vitest';
import { classForCard, computeSynergies } from '@/data/synergies';

describe('TFT dual-axis synergies and combos', () => {
  it('assigns deterministic class to every card', () => {
    const c1 = classForCard('card-sr-01', ['elegance']);
    const c2 = classForCard('card-sr-01', ['elegance']);
    expect(c1).toBe(c2);
    expect(['scholar', 'artisan', 'guardian', 'merchant', 'oracle']).toContain(c1);
  });

  it('activates 6-piece prismatic and combo synergies', () => {
    const board = [
      ['food', 'sanfang', 'artisan'],
      ['food', 'sanfang', 'artisan'],
      ['food', 'scholar'],
      ['food', 'guardian'],
      ['food', 'merchant'],
      ['food', 'oracle'],
    ];
    const res = computeSynergies(board);
    const food = res.find((s) => s.meta.id === 'food');
    const combo = res.find((s) => s.meta.id === 'combo_fangxiang_food');
    expect(food?.tier).toBe('prismatic');
    expect(food?.level).toBe(6);
    expect(combo?.tier).toBe('combo');
  });

  it('activates pinduoduo when 4+ traits active and lone wolf on 5-card 0-synergy', () => {
    const pdd = computeSynergies([
      ['food', 'scholar'],
      ['food', 'scholar'],
      ['temple', 'guardian'],
      ['temple', 'guardian'],
    ]);
    expect(pdd.some((s) => s.meta.id === 'combo_pinduoduo')).toBe(true);

    const wolf = computeSynergies([
      ['food', 'scholar'],
      ['temple', 'artisan'],
      ['elegance', 'guardian'],
      ['heroes', 'merchant'],
      ['scenery', 'oracle'],
    ]);
    expect(wolf.some((s) => s.meta.id === 'combo_lone_wolf')).toBe(true);
  });
});
