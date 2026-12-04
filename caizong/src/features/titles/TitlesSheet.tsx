// 称号 Sheet：12 行，已解锁可佩戴/卸下（佩戴唯一），未领悟显示「相处中」。
import { useGame } from '../../game/store';
import { INSIGHT_GOAL, TITLES } from './data';
import { isRevealed } from './index';
import type { SaveData, TitleId } from '../../game/types';

export function TitlesSheet({ notify }: { notify: (msg: string) => void; close: () => void }) {
  const save = useGame((s) => s) as SaveData;
  const title = save.title ?? { equipped: null, unlocked: [], insight: {} };
  const equipped = title.equipped;
  const unlocked = title.unlocked;
  const insight = title.insight;

  const equip = (id: TitleId) => {
    useGame.getState().transact((s) => {
      const t = s.title ?? { equipped: null, unlocked: [], insight: {} };
      return { title: { ...t, equipped: t.equipped === id ? null : id } };
    });
    notify(equipped === id ? '已卸下称号。' : '已佩戴称号，出发去领悟它。');
  };

  return (
    <div className="cz-titles-list">
      {TITLES.map((def) => {
        const isUnlocked = unlocked.includes(def.id);
        const isEquipped = equipped === def.id;
        const revealed = isRevealed(save, def.id);
        const progress = insight[def.id] ?? 0;
        return (
          <div
            className={`cz-titles-row ${isUnlocked ? 'unlocked' : 'locked'} ${isEquipped ? 'equipped' : ''}`}
            key={def.id}
          >
            <span className="cz-titles-name">
              <b>{def.name}</b>
              {!isUnlocked && <small className="cz-titles-cond">解锁条件：{def.desc}</small>}
              {isUnlocked && !revealed && (
                <small className="cz-titles-grow">相处中 · 再出行 {INSIGHT_GOAL - progress} 次领悟</small>
              )}
            </span>
            <span className="cz-titles-effect">{revealed ? def.effectText : isUnlocked ? '相处中 · 效果慢慢领悟' : '—'}</span>
            {isUnlocked && (
              <button className="cz-titles-toggle" onClick={() => equip(def.id)} aria-pressed={isEquipped}>
                {isEquipped ? '卸下' : '佩戴'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
