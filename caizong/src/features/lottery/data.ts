// 福签模块静态数据：签文池与奖池定义。
// 奖池里不出现明信片；签文按稀有度分 common / rare 两档。

export type CharmRarity = 'common' | 'rare';

export interface CharmDef {
  id: string;
  name: string;
  text: string;
  rarity: CharmRarity;
  /** 剪影底色（未获得时的占位色） */
  tint: string;
}

export const CHARM_RARITY_LABEL: Record<CharmRarity, string> = { common: '常签', rare: '珍签' };

/** 16 张签文：12 common + 4 rare */
export const CHARMS: CharmDef[] = [
  { id: 'charm-01', name: '风平签', rarity: 'common', tint: '#8fbf4d', text: '风把路吹平了，今儿出门，顺。' },
  { id: 'charm-02', name: '青苗签', rarity: 'common', tint: '#7f9569', text: '青苗一夜蹿了一掌高，地气是暖的。' },
  { id: 'charm-03', name: '闲逛签', rarity: 'common', tint: '#c9a36b', text: '慢慢走，路自己会往你脚下让。' },
  { id: 'charm-04', name: '四喜签', rarity: 'common', tint: '#d9a441', text: '四喜临门，门开的时候记得笑一笑。' },
  { id: 'charm-05', name: '细雨签', rarity: 'common', tint: '#8aa8c8', text: '细雨不碍事，伞是给别人看的。' },
  { id: 'charm-06', name: '炉火签', rarity: 'common', tint: '#b5533c', text: '炉火正旺，回来时添一把柴。' },
  { id: 'charm-07', name: '聚缘签', rarity: 'common', tint: '#a985d6', text: '缘分在路口等你，别急着拐弯。' },
  { id: 'charm-08', name: '麦浪签', rarity: 'common', tint: '#d9c069', text: '麦浪滚到脚边，裤脚沾了也值。' },
  { id: 'charm-09', name: '夜灯签', rarity: 'common', tint: '#6b7fa0', text: '夜灯一盏盏亮着，像替人留的门。' },
  { id: 'charm-10', name: '灶暖签', rarity: 'common', tint: '#c98a5a', text: '灶上的水开了，饭在锅里等人。' },
  { id: 'charm-11', name: '远行签', rarity: 'common', tint: '#5e8434', text: '鞋底磨平了一层，路就多走了一段。' },
  { id: 'charm-12', name: '逢友签', rarity: 'common', tint: '#e08a9a', text: '旧友在巷口，正好打个招呼。' },
  { id: 'charm-13', name: '锦鲤签', rarity: 'rare', tint: '#e0657a', text: '锦鲤跃过门槛，今年顺风又顺水。' },
  { id: 'charm-14', name: '云开签', rarity: 'rare', tint: '#4bb3aa', text: '云一开，满城的光都落下。' },
  { id: 'charm-15', name: '星子签', rarity: 'rare', tint: '#3f5fa8', text: '星子落进碗里，搅一搅就亮了。' },
  { id: 'charm-16', name: '福至签', rarity: 'rare', tint: '#d94f4f', text: '福至而不声张，悄悄收进兜里就好。' },
];

export const CHARM_BY_ID = new Map(CHARMS.map((c) => [c.id, c]));

/** 签文抽取权重：common 80% / rare 20% */
export const CHARM_POOL_WEIGHT: Record<CharmRarity, number> = { common: 0.8, rare: 0.2 };

/** 保底：第 10 抽必出 rare 签文或四叶草×2（lotteryPity 计数到 10） */
export const PITY_AT = 10;

/** 单抽消耗与十连消耗 */
export const DRAW_TICKETS = 5;
export const DRAW_TEN_TICKETS = DRAW_TICKETS * 10;

/** 金签兑换：10 金签换 1 张指定 rare 签文 */
export const GOLD_TICKETS_PER_RARE = 10;

/** 每日签券上限（真实日期重置） */
export const DAILY_TICKET_CAP = 15;

/** 单抽常规奖池：不出明信片 */
export interface LootItem {
  kind: 'clover' | 'meal' | 'seed' | 'dust' | 'fragment' | 'charm';
  amount?: number;
  mealId?: string;
  seedId?: string;
  charmId?: string;
  rarity?: CharmRarity;
}

export function randomMealIds(): string[] {
  return ['guobianhu', 'luobofan', 'nanguatang', 'fotiaoqiang'];
}

export function randomSeedIds(): string[] {
  return ['greens', 'radish', 'pumpkin'];
}
