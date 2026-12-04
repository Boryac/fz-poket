// 称号定义：12 个，解锁条件 / 人话效果文案 / 数值修正。
// 修正幅度控制在 modifiers 护栏内（见 game/modifiers.ts collectMods）。
import { DESTINATIONS, POSTCARD_BY_ID } from '../../game/data';
import type { FeatureMods } from '../../game/modifiers';
import type { SaveData, TitleId } from '../../game/types';

export interface TitleDef {
  id: TitleId;
  name: string;
  desc: string;
  /** 解锁条件（纯函数，读存档） */
  unlockCheck: (save: SaveData) => boolean;
  /** 完整数值文案（clarity 或 insight≥3 时展示） */
  effectText: string;
  /** 数值修正（只有佩戴中的称号生效） */
  mods: FeatureMods;
}

const hasRarePostcard = (save: SaveData): boolean =>
  save.postcards.some((id) => ['SSR', 'UR'].includes(POSTCARD_BY_ID.get(id)?.rarity ?? ''));

/** 集齐 13 个区县的章（集章护照） */
const allDistrictsStamped = (save: SaveData): boolean =>
  Object.keys(save.stamps ?? {}).length >= DESTINATIONS.length;

/** 明信片墙 3 格全满 */
const wallFull = (save: SaveData): boolean =>
  (save.wall ?? [null, null, null]).every((id) => id !== null);

export const TITLES: TitleDef[] = [
  {
    id: 'first-step',
    name: '初次远行',
    desc: '送菜总出门 1 次。',
    unlockCheck: (s) => s.stats.trips >= 1,
    effectText: '出门更利索：旅途时长 -5%',
    mods: { travel: { durationFactor: 0.95 } },
  },
  {
    id: 'walker',
    name: '熟门熟路',
    desc: '累计出门 10 次。',
    unlockCheck: (s) => s.stats.trips >= 10,
    effectText: '路上更容易遇见朋友（+10%）',
    mods: { travel: { encounterDelta: 0.1 } },
  },
  {
    id: 'veteran',
    name: '老旅伴',
    desc: '累计出门 50 次。',
    unlockCheck: (s) => s.stats.trips >= 50,
    effectText: '明信片更容易出稀有（稀有度倾斜 +20%）',
    mods: { travel: { rarityTilt: 0.2 } },
  },
  {
    id: 'collector',
    name: '纸上福州',
    desc: '收集 30 张明信片。',
    unlockCheck: (s) => s.postcards.length >= 30,
    effectText: '明信片更容易出稀有（稀有度倾斜 +15%）',
    mods: { travel: { rarityTilt: 0.15 } },
  },
  {
    id: 'gardener',
    name: '会种菜的人',
    desc: '菜园累计收获 20 次。',
    unlockCheck: (s) => s.stats.harvests >= 20,
    effectText: '菜园长得更快（时长 -10%）、收成更足（+15%）',
    mods: { garden: { growFactor: 0.9, yieldFactor: 1.15 } },
  },
  {
    id: 'chef',
    name: '厨房常客',
    desc: '累计做出 10 份便当。',
    unlockCheck: (s) => s.stats.meals >= 10,
    effectText: '小灶的手艺让旅途更顺（时长 -8%）',
    mods: { travel: { durationFactor: 0.92 } },
  },
  {
    id: 'host',
    name: '朋友很多',
    desc: '见过 5 位不同的动物朋友。',
    unlockCheck: (s) => Object.values(s.friends).filter((n) => n > 0).length >= 5,
    effectText: '朋友串门回礼更厚（+15%）',
    mods: { visitor: { giftFactor: 1.15 } },
  },
  {
    id: 'gourmand',
    name: '留客吃饭',
    desc: '累计招待朋友 10 次。',
    unlockCheck: (s) => s.stats.feeds >= 10,
    effectText: '留客吃饭，回礼更厚（+25%）、朋友来得更勤（间隔 -10%）',
    mods: { visitor: { giftFactor: 1.25, delayFactor: 0.9 } },
  },
  {
    id: 'lucky',
    name: '稀有一页',
    desc: '拥有 SSR 或 UR 明信片。',
    unlockCheck: hasRarePostcard,
    effectText: '明信片更容易出稀有（稀有度倾斜 +30%）',
    mods: { travel: { rarityTilt: 0.3 } },
  },
  {
    id: 'guide',
    name: '榕城向导',
    desc: '13 个区县集齐护照章。',
    unlockCheck: allDistrictsStamped,
    effectText: '对老城熟得很，路上更容易遇见朋友（+15%）',
    mods: { travel: { encounterDelta: 0.15 } },
  },
  {
    id: 'social',
    name: '串门达人',
    desc: '累计接待朋友 20 次（社交模块上线前的替代条件）。',
    unlockCheck: (s) => s.stats.visits >= 20,
    effectText: '朋友来得更勤（串门间隔 -15%）',
    mods: { visitor: { delayFactor: 0.85 } },
  },
  {
    id: 'curator',
    name: '墙面 curator',
    desc: '明信片墙 3 格摆满。',
    unlockCheck: wallFull,
    effectText: '家里有面子：回礼更厚（+10%）、旅途更顺（时长 -5%）',
    mods: { visitor: { giftFactor: 1.1 }, travel: { durationFactor: 0.95 } },
  },
];

export const TITLE_BY_ID = new Map(TITLES.map((t) => [t.id, t]));

/** 佩戴出行 N 次后领悟（隐藏机制可发现：clarity 或 insight≥3 展开数值） */
export const INSIGHT_GOAL = 3;
