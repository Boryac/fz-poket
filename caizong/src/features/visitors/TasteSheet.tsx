// 口味笔记 Sheet：8 位朋友 × 已发现口味；未发现显示「？」；
// 直白模式（clarity=true）下直接显示全部 favorite。
import { useGame } from '../../game/store';
import { FRIENDS, FRIEND_ORDER, MEALS, MEAL_ORDER, SEED_ORDER, isMealId } from '../../game/data';
import type { FeedId, TasteVerdict } from '../../game/types';
import { InfoTip } from '../../components/InfoTip';
import './visitors.css';

const FEEDS: FeedId[] = [...SEED_ORDER, ...MEAL_ORDER, 'tea', 'seal'];

function feedLabel(id: FeedId): string {
  if (isMealId(id)) return MEALS[id].name;
  if (id === 'tea') return '茉莉花茶';
  if (id === 'seal') return '寿山石印章';
  return id;
}

export function TasteSheet({ close: _close }: { notify: (msg: string) => void; close: () => void }) {
  const tasteNotes = useGame((s) => s.tasteNotes);
  const clarity = useGame((s) => s.settings?.clarity ?? false);

  return (
    <div className="cz-visitors-taste">
      {FRIEND_ORDER.map((friendId) => {
        const notes = tasteNotes?.[friendId] ?? {};
        return (
          <section key={friendId} className="cz-visitors-taste-row">
            <b>{FRIENDS[friendId].name}</b>
            <div className="cz-visitors-taste-grid">
              {FEEDS.map((id) => {
                const verdict: TasteVerdict | undefined = notes[id];
                // 直白模式：没喂过的也直接显示 favorite
                const shown = verdict ?? (clarity && FRIENDS[friendId].favorite === id ? 'like' : undefined);
                if (!shown) {
                  return (
                    <span key={id} className="cz-visitors-taste-cell unknown">
                      ？
                    </span>
                  );
                }
                return (
                  <span key={id} className={`cz-visitors-taste-cell ${shown}`}>
                    {shown === 'like' ? '爱吃' : '不爱吃'}
                    <small>{feedLabel(id)}</small>
                  </span>
                );
              })}
            </div>
          </section>
        );
      })}
      <p className="cz-visitors-taste-foot">
        <InfoTip text="喂到喜欢的记「爱吃」，不喜欢的记「不爱吃」并好感 -1。直白模式下直接显示它最爱的味道。" label="口味笔记" />
      </p>
    </div>
  );
}
