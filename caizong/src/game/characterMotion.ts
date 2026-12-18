import type { CharacterAction } from './sceneState';

export const keyPose: Record<CharacterAction, number> = {
  idle: 0,
  eat: 1,
  read: 2,
  write: 3,
  wash: 4,
  water_plant: 5,
  groom: 6,
  collect_clover: 7,
  pack: 8,
  pond: 9,
  sleep: 10,
  wait_stove: 11,
  walk_front: 12,
  walk_side: 13,
  walk_out: 14,
  return: 15,
};

export interface Mark {
  x: number;
  y: number;
  width: number;
}

export function pathTo(from: Mark, to: Mark, aspect: number, elapsed: number, stroll: boolean) {
  const dx = to.x - from.x;
  const dy = (to.y - from.y) / aspect;
  const distance = Math.hypot(dx, dy) / ((from.width + to.width) / 2);
  const duration = distance < 0.08 ? 0 : stroll ? 4200 : Math.min(3600, Math.max(510, distance * 900));
  const t = duration ? Math.min(1, elapsed / duration) : 1;
  const p = t * t * (3 - 2 * t);
  const side = Math.abs(dx) > Math.abs(dy);
  return {
    mark: {
      x: from.x + dx * p,
      y: from.y + (to.y - from.y) * p,
      width: from.width + (to.width - from.width) * p,
    },
    moving: t < 1,
    step: (distance * p) / 0.29,
    side,
    flip: dx < 0,
    back: dy < 0,
  };
}
