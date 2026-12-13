export type SynergyAxis = 'origin' | 'class' | 'combo';
export type SynergyTier = 'none' | 'bronze' | 'gold' | 'prismatic' | 'combo';

export interface SynergyMeta {
  id: string;
  name: string;
  axis: 'origin' | 'class';
  vertical?: boolean;
  desc2: string;
  desc4: string;
  desc6?: string;
}

export const SYNERGIES: SynergyMeta[] = [
  // 8 Origins
  { id: 'food', name: '烟火食肆', axis: 'origin', vertical: true, desc2: '每轮首错保4分不断连击', desc4: '前2错保5分，每题+2s', desc6: '【棱彩】前3错保6分，+3s且答对+3分' },
  { id: 'temple', name: '禅韵古刹', axis: 'origin', desc2: '免疫首次负面事件或干扰', desc4: '免疫前2次负面/干扰并反+3分；尾局+3分' },
  { id: 'elegance', name: '闽都风雅', axis: 'origin', vertical: true, desc2: '2连对起每题+2分', desc4: '2连对起+4分；4连对送破局', desc6: '【棱彩】连击+2/层(上限+8)，3连起施放迷雾' },
  { id: 'heroes', name: '海丝英杰', axis: 'origin', vertical: true, desc2: '每轮1次「破局」', desc4: '每轮2次「破局」，技能题+3分', desc6: '【棱彩】3破局+1换题，技能题×1.35' },
  { id: 'scenery', name: '榕城山水', axis: 'origin', vertical: true, desc2: '每题+3s；快答+2分', desc4: '每题+5s；快答+4分', desc6: '【棱彩】+6s；快答+6分；首超时保底+5分' },
  { id: 'sanfang', name: '三坊七巷', axis: 'origin', desc2: '擅长分类题+2分', desc4: '擅长+4分，权重75%，主场赠干扰' },
  { id: 'minriver', name: '江海潮声', axis: 'origin', desc2: '落后时答对+3分', desc4: '落后+5分；反超潮涌+6分并获护盾' },
  { id: 'folk', name: '乡土民俗', axis: 'origin', desc2: '正面事件+60%，负面-40%', desc4: '同左，且事件后下题+5分' },
  // 5 Classes
  { id: 'scholar', name: '文士', axis: 'class', vertical: true, desc2: '15%暴击得分×1.4', desc4: '30%暴击，3连+2分', desc6: '【棱彩】50%暴击×1.55' },
  { id: 'artisan', name: '匠师', axis: 'class', desc2: '锻造+1「破局」', desc4: '锻造破局/换题/加注，高星加分' },
  { id: 'guardian', name: '镇岳', axis: 'class', desc2: '8人扣血-3；1v1+1护盾', desc4: '8人扣血-7；1v1+2护盾且容错+1' },
  { id: 'merchant', name: '商贾', axis: 'class', vertical: true, desc2: '8人+2金；1v1赏金+2分', desc4: '8人+4金；1v1赏金+4分', desc6: '【棱彩】8人+7金(利息上限7)；1v1+6分' },
  { id: 'oracle', name: '占卜', axis: 'class', desc2: '首题自动排1错，正面+30%', desc4: '前2题自动排1错，正面+60%' },
];

export const SYNERGY_MAP = new Map(SYNERGIES.map((s) => [s.id, s]));

const CLASS_POOL = ['scholar', 'artisan', 'guardian', 'merchant', 'oracle'] as const;

export function classForCard(cardDefId: string, originTags: string[]): string {
  // FNV-1a 32-bit matching Go edge/internal/battle/synergy.go ClassForCard
  let h = 2166136261 >>> 0;
  for (let i = 0; i < cardDefId.length; i++) {
    h ^= cardDefId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const v = h >>> 0;
  if (originTags.length > 0) {
    const first = originTags[0];
    if ((first === 'elegance' || first === 'sanfang') && v % 3 !== 0) return 'scholar';
    if ((first === 'heroes' || first === 'food') && v % 3 !== 0) return 'artisan';
    if ((first === 'temple' || first === 'scenery') && v % 3 !== 0) return 'guardian';
    if (first === 'minriver' && v % 3 !== 0) return 'merchant';
    if (first === 'folk' && v % 3 !== 0) return 'oracle';
  }
  return CLASS_POOL[v % CLASS_POOL.length];
}

export interface ComputedSynergy {
  meta: {
    id: string;
    name: string;
    axis: SynergyAxis;
    desc2: string;
    desc4: string;
    desc6?: string;
    isCombo?: boolean;
  };
  count: number;
  level: 0 | 1 | 2 | 4 | 6;
  tier: SynergyTier;
}

export function computeSynergies(cardTagsList: string[][]): ComputedSynergy[] {
  const counts = new Map<string, number>();
  for (const tags of cardTagsList) {
    for (const t of new Set(tags)) {
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }

  const activeLevels = new Map<string, number>();
  let baseActiveCount = 0;
  const out: ComputedSynergy[] = [];

  for (const meta of SYNERGIES) {
    const count = counts.get(meta.id) ?? 0;
    if (count === 0) continue;
    let level: 0 | 2 | 4 | 6 = 0;
    let tier: SynergyTier = 'none';
    if (meta.vertical) {
      if (count >= 6) {
        level = 6;
        tier = 'prismatic';
      } else if (count >= 4) {
        level = 4;
        tier = 'gold';
      } else if (count >= 2) {
        level = 2;
        tier = 'bronze';
      }
    } else {
      if (count >= 4) {
        level = 4;
        tier = 'gold';
      } else if (count >= 2) {
        level = 2;
        tier = 'bronze';
      }
    }
    if (level > 0) {
      activeLevels.set(meta.id, level);
      baseActiveCount++;
    }
    out.push({ meta, count, level, tier });
  }

  const pushCombo = (id: string, name: string, desc: string) => {
    out.unshift({
      meta: { id, name, axis: 'combo', desc2: desc, desc4: desc, isCombo: true },
      count: 2,
      level: 1,
      tier: 'combo',
    });
  };

  if ((activeLevels.get('sanfang') ?? 0) >= 2 && (activeLevels.get('food') ?? 0) >= 2) {
    pushCombo('combo_fangxiang_food', '合鸣·坊巷烟火', '主场题额外+2分，且额外+1次容错');
  }
  if ((activeLevels.get('temple') ?? 0) >= 2 && (activeLevels.get('elegance') ?? 0) >= 2) {
    pushCombo('combo_temple_elegance', '合鸣·古刹风雅', '持有护盾时连击额外+2分');
  }
  if ((activeLevels.get('heroes') ?? 0) >= 2 && (activeLevels.get('minriver') ?? 0) >= 2) {
    pushCombo('combo_heroes_minriver', '合鸣·海丝潮声', '落后时用技能答对触发怒涛+5分');
  }
  if ((activeLevels.get('scenery') ?? 0) >= 2 && (activeLevels.get('folk') ?? 0) >= 2) {
    pushCombo('combo_scenery_folk', '合鸣·山水民俗', '随机事件题快答对额外+4分');
  }
  if (baseActiveCount >= 4) {
    pushCombo('combo_pinduoduo', '合鸣·百花齐放', '激活≥4个特质/职业：全题答对+3分，赠1次干扰');
  } else if (cardTagsList.length >= 5 && baseActiveCount <= 1) {
    pushCombo('combo_lone_wolf', '合鸣·孤胆独行', '≥5卡独狼阵：全题答对+4分，赠破局+加注');
  }

  const tierRank: Record<SynergyTier, number> = {
    combo: 5,
    prismatic: 4,
    gold: 3,
    bronze: 2,
    none: 1,
  };
  return out.sort((a, b) => tierRank[b.tier] - tierRank[a.tier] || b.count - a.count);
}
