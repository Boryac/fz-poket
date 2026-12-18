import { it, expect } from 'vitest';
import { slots, slotOf, packInto, points, viewBox } from '../src/game/tripBoard';
import { ITEM_ORDER, MEAL_ORDER, DESTINATIONS, SPECIAL_DESTINATIONS } from '../src/game/data';

it('each supply goes in its own pocket and only replaces matching items', () => {
  for (const id of [...MEAL_ORDER, ...ITEM_ORDER]) {
    expect(slots[slotOf(id)]).toBeTruthy();
    expect(packInto([], id, 'wrong')).toEqual([]);
    expect(packInto([id], id, slotOf(id))).toEqual([id]);
  }
  expect(packInto(['food', 'map', 'tea'], 'seal', 'special')).toEqual(['food', 'map', 'seal']);
});
it('maps all normal regions and UR stories to a spot', () => {
  for (const d of [...DESTINATIONS, ...SPECIAL_DESTINATIONS]) expect(points[d.regionId ?? d.id]).toBeDefined();
});
it('keeps zoom and panning in bounds', () => {
  expect(viewBox(350, -500, 5, 300, 400)).toEqual({ x: 300, y: -400, z: 3 });
  expect(viewBox(30, -50, 1, 300, 400)).toMatchObject({ x: 0, z: 1 });
});
