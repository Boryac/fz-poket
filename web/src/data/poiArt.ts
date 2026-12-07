import type { Poi } from '@/types';
import { CARDS } from './cards';

const CARD = '/assets/cards';

// 该点位代表卡面：按 poiId 查第一张已解锁卡的卡面，消除「鼓山显示水榭戏台」「温泉公园显示肉燕」这类张冠李戴。
function poiRepresentativeArt(poi: Poi): string | null {
  const card = CARDS.find((c) => c.poiId === poi.id && c.unlocked);
  return card?.artUrl ?? null;
}

const THEME_ART: Record<string, string> = {
  坊巷: `${CARD}/card-n-01-yuwan.webp`,
  商帮: `${CARD}/card-n-02-rouyan.webp`,
  近代建筑: `${CARD}/card-sr-03-linzexu.webp`,
  双塔: '/assets/baita.webp',
  江心: `${CARD}/card-sr-01-shuixiexintai.webp`,
  船政文化: `${CARD}/card-ur-02-chuanzheng.webp`,
  摩崖登山: `${CARD}/card-n-12-gushan.webp`,
  园林: `${CARD}/card-n-14-west-lake-willow.webp`,
  温泉: `${CARD}/card-n-21-wenquan-egg.webp`,
  日常风物: `${CARD}/card-n-09-banyan-tree.webp`,
  在地生活: `${CARD}/card-n-04-guangbing.webp`,
};

const TAGLINES: Record<string, string> = {
  坊巷: '福州老巷，千年文脉',
  商帮: '闽商旧埠，百年商帮',
  近代建筑: '万国建筑，烟台山色',
  双塔: '双塔凌空，榕城对望',
  江心: '江心孤岛，灯火中洲',
  船政文化: '船政摇篮，向海图强',
  摩崖登山: '鼓山摩崖，千年石刻',
  园林: '西湖园林，闽都清趣',
  温泉: '温泉之城，汤泉养心',
  日常风物: '街巷日常，人间烟火',
  在地生活: '老店烟火，在地生活',
};

export function poiArt(poi: Poi): string {
  return poiRepresentativeArt(poi) ?? poi.imageUrl ?? THEME_ART[poi.theme] ?? `${CARD}/card-back.webp`;
}

export function poiTagline(poi: Poi): string {
  return poi.tagline ?? TAGLINES[poi.theme] ?? poi.address ?? '福州风物，到场即见';
}
