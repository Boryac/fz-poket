// collection 模块入口：集章护照（插槽 + Sheet + Hub）+ settled 称号钩子 + 月度回顾（插槽 + Sheet + Hub）。
// 集成（由主线程在 features/index.ts 追加）：import './collection';
import { registerHook } from '../../game/featureHooks';
import { registerSheet, registerSlot, registerHub } from '../slots';
import { shouldUnlockGuide, GUIDE_TITLE_ID } from './logic';
import { PassportPanel, PassportSheet } from './PassportPanel';
import { ReviewPanel, ReviewSheet } from './ReviewSheet';

// 集章护照：图鉴页插槽（order 10，ReviewPanel 之前）
registerSlot('album', 10, PassportPanel);
registerSheet({ id: 'passport', title: '集章护照', wide: true, component: PassportSheet });
registerHub({ id: 'passport', label: '集章护照', hint: '13 区县章印册' });

// 月度回顾：图鉴页插槽（order 20）+ 月份切换统计 + 全服动态分享
registerSlot('album', 20, ReviewPanel);
registerSheet({ id: 'review', title: '月度回顾', wide: true, component: ReviewSheet });
registerHub({ id: 'review', label: '月度回顾', hint: '每月小结' });

// 集齐十三区县 → 解锁「榕城向导」称号（称号定义归 titles 模块，这里只写 id）
registerHook('settled', 'collection-guide', (api) => {
  const s = api.get();
  if (!shouldUnlockGuide(s.stamps ?? {}, s.title?.unlocked ?? [])) return;
  api.transact((cur) => {
    const unlocked = cur.title?.unlocked ?? [];
    if (unlocked.includes(GUIDE_TITLE_ID)) return;
    return {
      title: {
        equipped: cur.title?.equipped ?? null,
        unlocked: [...unlocked, GUIDE_TITLE_ID],
        insight: cur.title?.insight ?? {},
      },
    };
  });
  api.notify('集齐十三区县，获得称号：榕城向导');
});
