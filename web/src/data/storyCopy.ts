// 解锁提示文案：来自素材包 text/STORY-CONTENT.md 的定稿，供门禁页与解锁提示共用。
import type { StoryUnlockKey } from '@/types';

export const UNLOCK_LABEL: Record<StoryUnlockKey, string> = {
  open: '开包',
  collection: '图鉴',
  shop: '商店',
  exchange: '换卡',
  battle: '对战',
  growth: '养成',
};

/** 解锁当刻的提示。 */
export const UNLOCK_HINT: Record<StoryUnlockKey, string> = {
  open: '开包解锁了：巷口的灯亮了，第一包在等你。',
  collection: '图鉴解锁了：卡收进来才算数，皱了榕榕要找你算账。',
  shop: '小店解锁了：尘攒够了，就能去店里看看，别急。',
  exchange: '换卡解锁了：换你缺的，不换你馋的，馋的下次再说。',
  battle: '对弈解锁了：砚都磨好了，对手也坐好了，该你上了。',
  growth: '成长解锁了：店开了，单成了，守卷人的名分落定了。',
};

/** 提前点到对应入口时的说明。 */
export const LOCKED_HINT: Record<StoryUnlockKey, string> = {
  open: '还没到巷口呢，残页还没热，先往前走。',
  collection: '卡还没到手，图鉴空着也是空着，等开包回来。',
  shop: '店还没开张，尘也还没攒够，先去上下杭走一趟。',
  exchange: '换卡的摊子还没摆出来，重复卡先留着，别急着拆。',
  battle: '砚还没磨好，对手还没坐好，论剑的日子在乌塔清晨。',
  growth: '小店还没开张，名分也还没落定，等中洲岛的黄昏。',
};

/** 解锁该功能所需要到达的幕（用于门禁页指路）。 */
export const UNLOCK_ACT: Record<StoryUnlockKey, string> = {
  open: 'act1',
  collection: 'act1',
  shop: 'act2',
  exchange: 'act2',
  battle: 'act4',
  growth: 'act5',
};
