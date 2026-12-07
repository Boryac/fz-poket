export interface SynergyMeta {
  id: string;
  name: string;
  desc2: string;
  desc4: string;
}

export const SYNERGIES: SynergyMeta[] = [
  { id: 'food', name: '烟火食肆', desc2: '每轮首次答错保留4分且不断连击', desc4: '每轮前2次答错保留5分，且每题+2s' },
  { id: 'temple', name: '禅韵古刹', desc2: '免疫本局首次负面随机事件', desc4: '免疫前2次负面事件；第8-10题答对+3分' },
  { id: 'elegance', name: '闽都风雅', desc2: '2连对起每题答对+2分', desc4: '2连对起每题+4分；5连对送1次排错' },
  { id: 'heroes', name: '海丝英杰', desc2: '每轮获得1次「破局」排错技能', desc4: '每轮2次「破局」，使用后答对+2分' },
  { id: 'scenery', name: '榕城山水', desc2: '每题+3s；剩≥10s快答对+2分', desc4: '每题+5s；剩≥12s快答对+4分' },
  { id: 'sanfang', name: '三坊七巷', desc2: '擅长分类题答对+2分', desc4: '擅长题+4分，擅长权重提至75%' },
  { id: 'minriver', name: '江海潮声', desc2: '落后时答对+3分', desc4: '落后时+5分；反超触发1次潮涌+5分' },
  { id: 'folk', name: '乡土民俗', desc2: '正面事件权重+50%，负面-30%', desc4: '同左，且任意事件后下题答对+4分' },
];

export const SYNERGY_MAP = new Map(SYNERGIES.map((s) => [s.id, s]));

export interface ComputedSynergy {
  meta: SynergyMeta;
  count: number;
  level: 0 | 2 | 4;
}

export function computeSynergies(cardTagsList: string[][]): ComputedSynergy[] {
  const counts = new Map<string, number>();
  for (const tags of cardTagsList) {
    for (const t of new Set(tags)) {
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  return SYNERGIES.map((meta) => {
    const count = counts.get(meta.id) ?? 0;
    const level: 0 | 2 | 4 = count >= 4 ? 4 : count >= 2 ? 2 : 0;
    return { meta, count, level };
  })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.level - a.level || b.count - a.count);
}
