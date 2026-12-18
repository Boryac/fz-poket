import { ITEMS, isMealId } from './data';
import type { PackItem } from './types';

export const slots = { food: '便当', umbrella: '雨伞', map: '地图', special: '护符' };
export function slotOf(id: PackItem) {
  return isMealId(id) ? 'food' : ITEMS[id].slot;
}
export function packInto(pack: PackItem[], id: PackItem, target: string) {
  if (target !== slotOf(id)) return pack;
  return [...pack.filter((x) => slotOf(x) !== target), id];
}

export const points: Record<string, [number, number]> = {
  minqing: [11, 25],
  minhou: [27, 38],
  gulou: [43, 33],
  taijiang: [46, 48],
  cangshan: [39, 63],
  jinan: [58, 23],
  mawei: [64, 44],
  changle: [76, 59],
  lianjiang: [81, 31],
  luoyuan: [73, 10],
  yongtai: [16, 76],
  fuqing: [55, 84],
  pingtan: [89, 84],
};

export function viewBox(x: number, y: number, scale: number, w: number, h: number) {
  const z = Math.min(3, Math.max(1, scale));
  const bound = (v: number, side: number) => Math.sign(v) * Math.min(Math.abs(v), (side * (z - 1)) / 2);
  return { x: bound(x, w), y: bound(y, h), z };
}
