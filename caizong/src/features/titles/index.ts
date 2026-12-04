// 称号模块入口：数值修正（仅佩戴中，未领悟减半）+ 领悟/解锁钩子 + 成就 Sheet 插槽 + 称号 Sheet + Hub。
import { registerHook } from '../../game/featureHooks';
import { registerMods } from '../../game/modifiers';
import { registerSlot, registerSheet, registerHub } from '../slots';
import type { FeatureMods } from '../../game/modifiers';
import type { SaveData, TitleId } from '../../game/types';
import { INSIGHT_GOAL, TITLE_BY_ID, TITLES } from './data';
import { TitlesPanel } from './TitlesPanel';
import { TitlesSheet } from './TitlesSheet';
import './titles.css';

/** 称号存档（可选字段，读时兜底） */
function titleOf(save: SaveData): NonNullable<SaveData['title']> {
  return save.title ?? { equipped: null, unlocked: [], insight: {} };
}

/** 已领悟：clarity 直白模式，或佩戴出行满 INSIGHT_GOAL 次。 */
export function isRevealed(save: SaveData, id: TitleId): boolean {
  if (save.settings?.clarity) return true;
  return (titleOf(save).insight[id] ?? 0) >= INSIGHT_GOAL;
}

/** 佩戴中的称号：效果全文生效；未领悟（insight<3 且非 clarity）时效果减半（向中性偏移一半）。 */
function titleMods(save: SaveData): FeatureMods {
  const id = titleOf(save).equipped;
  if (!id) return {};
  const def = TITLE_BY_ID.get(id);
  if (!def) return {};
  const revealed = isRevealed(save, id);
  // 乘法项减半 = 向 1（中性）靠拢一半；加法项减半 = 向 0 靠拢一半
  const halve = (m: Record<string, number>): Record<string, number> =>
    Object.fromEntries(
      Object.entries(m).map(([k, v]) => [k, revealed ? v : (k === 'tierBias' ? v * 0.5 : 1 + (v - 1) * 0.5)]),
    );
  const out: FeatureMods = {};
  if (def.mods.travel) out.travel = halve(def.mods.travel as unknown as Record<string, number>) as never;
  if (def.mods.garden) out.garden = halve(def.mods.garden as unknown as Record<string, number>) as never;
  if (def.mods.visitor) out.visitor = halve(def.mods.visitor as unknown as Record<string, number>) as never;
  return out;
}

/** settled：佩戴中的称号到达目的地后 +1 领悟（用 insight 计数）。 */
function onSettled(api: Parameters<Parameters<typeof registerHook>[2]>[0], payload: { trip: { journey: { reached: boolean } } }): void {
  if (!payload.trip.journey.reached) return;
  api.transact((s) => {
    const id = titleOf(s).equipped;
    if (!id) return {};
    const insight = { ...titleOf(s).insight };
    insight[id] = (insight[id] ?? 0) + 1;
    return { title: { ...titleOf(s), insight } };
  });
}

/** boot/tick：检查解锁条件，新解锁写 title.unlocked 并通知。 */
function checkUnlocks(api: Parameters<Parameters<typeof registerHook>[2]>[0]): void {
  api.transact((s) => {
    const t = titleOf(s);
    const newly = TITLES.filter((def) => !t.unlocked.includes(def.id) && def.unlockCheck(s));
    if (newly.length === 0) return {};
    api.notify(`获得称号：${newly.map((def) => def.name).join('、')}`);
    return { title: { ...t, unlocked: [...t.unlocked, ...newly.map((def) => def.id)] } };
  });
}

/** 注册全部钩子与修正（模块入口直接调用；测试 reset 后可重复调用，同名去重）。 */
export function registerTitles(): void {
  registerMods('titles', (save) => titleMods(save));
  registerHook('settled', 'titles', onSettled as never);
  registerHook('boot', 'titles', checkUnlocks as never);
  registerHook('tick', 'titles', checkUnlocks as never);
}

registerTitles();

registerSlot('achievements', 10, TitlesPanel);
registerSheet({ id: 'titles', title: '称号', wide: true, component: TitlesSheet });
registerHub({ id: 'titles', label: '称号', hint: '解锁 12 枚，慢慢领悟' });
