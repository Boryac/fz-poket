import type { SetDef, VolumeDef } from '@/types';

export const VOLUMES: VolumeDef[] = [
  {
    id: 'culture-axis',
    name: '文化中轴卷',
    cardCount: 24,
    reward: '动态全景卷轴 + 纪念海报',
  },
  {
    id: 'min-river',
    name: '诗画闽江卷',
    cardCount: 20,
    reward: '动态全景卷轴 + 纪念海报',
  },
  {
    id: 'seaside',
    name: '魅力海滨卷',
    cardCount: 16,
    reward: '动态全景卷轴 + 纪念海报',
  },
];

export const SETS: SetDef[] = [
  {
    id: 'set-fangxiang',
    name: '坊巷双璧',
    cardIds: ['card-sr-01', 'card-sr-03'],
    reward: '坊巷双璧称号 + 图鉴特效',
  },
  {
    id: 'set-minwei',
    name: '闽味双绝',
    cardIds: ['card-n-01', 'card-n-02'],
    reward: '闽味双绝称号',
  },
  {
    id: 'set-mindu',
    name: '闽都珍艺',
    cardIds: ['card-ssr-02', 'card-ur-02-chuanzheng'],
    reward: '闽都珍艺称号 + 流光图鉴特效',
  },
];

export const VOLUME_MAP: Record<string, VolumeDef> = Object.fromEntries(
  VOLUMES.map((v) => [v.id, v]),
);
