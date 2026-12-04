// 奇遇 Sheet：展示 UR 联动卡、隐藏地点、已带回的特殊明信片与笔记。
// 未获得的内容不显示卡位/条目；只展示已经真实拿到的收藏。
import { useGame } from '../../game/store';
import { SPECIAL_DESTINATION_BY_ID, SPECIAL_JOURNEY_STEPS, SPECIAL_NOTES, UR_CARD_BY_ID, POSTCARD_BY_ID } from '../../game/data';
import { RarityTag } from '../../components/RarityTag';
import { StarIcon } from '../../components/Icons';
import './special.css';

function SpecialPostcardGrid({ ids, owned }: { ids: string[]; owned: string[] }) {
  const cards = ids
    .filter((id) => owned.includes(id))
    .map((id) => POSTCARD_BY_ID.get(id))
    .filter((def): def is NonNullable<typeof def> => !!def);
  if (cards.length === 0) return <p className="empty-note">还没有带回奇遇明信片。</p>;
  return (
    <div className="cz-special-postcards">
      {cards.map((def, i) => (
        <div className="cz-special-postcard" key={def.id} style={{ transform: `rotate(${((i % 3) - 1) * 0.8}deg)` }}>
          <span className="cz-special-postcard-frame">
            <img src={`assets/postcards/thumbs/${def.id}.webp`} alt={def.title} draggable={false} />
            <RarityTag rarity={def.rarity} className="postcard-rarity" />
          </span>
          <b>{def.title}</b>
        </div>
      ))}
    </div>
  );
}

export function SpecialSheet({ close }: { notify: (msg: string) => void; close: () => void }) {
  const urCards = useGame((s) => s.urCards ?? []);
  const hiddenUnlocks = useGame((s) => s.hiddenUnlocks ?? []);
  const specialNotes = useGame((s) => s.specialNotes ?? []);
  const specialVisits = useGame((s) => s.specialVisits ?? {});
  const owned = useGame((s) => s.postcards);

  const cards = urCards.map((id) => UR_CARD_BY_ID.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
  const scenes = hiddenUnlocks
    .map((id) => SPECIAL_DESTINATION_BY_ID.get(id))
    .filter((s): s is NonNullable<typeof s> => !!s);

  if (cards.length === 0) {
    return (
      <div className="cz-special">
        <div className="cz-special-empty">
          <span className="cz-special-empty-icon"><StarIcon size={34} /></span>
          <b>还没触发奇遇</b>
          <p>抽到 UR 卡后，菜总会想起一个只有它找得到的隐藏地点。</p>
        </div>
        <button className="btn wide" onClick={close}>合上</button>
      </div>
    );
  }

  return (
    <div className="cz-special">
      {cards.map((card) => {
        const scene = scenes.find((s) => s.id === card.sceneId) ?? SPECIAL_DESTINATION_BY_ID.get(card.sceneId);
        if (!scene) return null;
        const notes = SPECIAL_NOTES.filter((n) => n.sceneId === scene.id && specialNotes.includes(n.id));
        const visits = specialVisits[scene.id] ?? 0;
        return (
          <div className="cz-special-entry" key={card.id}>
            <div className="cz-special-ur">
              <span className="cz-special-ur-mark">UR</span>
              <div>
                <b>{card.name}</b>
                <small>{card.poi} · 联动已送达</small>
              </div>
            </div>

            <section className="cz-special-scene">
              <div className="cz-special-scene-head">
                <b>{scene.name}</b>
                <span className="cz-special-scene-tag">隐藏地点</span>
              </div>
              <p>{scene.blurb}</p>
              <small>{visits > 0 ? `菜总已经去过 ${visits} 次` : '下次出行有概率误入'}</small>
            </section>

            {visits > 0 && (
              <section className="cz-special-section">
                <div className="section-title"><b>剧情回顾</b></div>
                <ol className="cz-special-story">
                  {(SPECIAL_JOURNEY_STEPS[scene.id] ?? []).map((step) => (
                    <li key={step.title}>
                      <b>{step.title}</b>
                      <p>{step.text}</p>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <section className="cz-special-section">
              <div className="section-title">
                <b>带回的明信片</b>
                <span>{scene.postcardIds.filter((id) => owned.includes(id)).length} 张</span>
              </div>
              <SpecialPostcardGrid ids={scene.postcardIds} owned={owned} />
            </section>

            <section className="cz-special-section">
              <div className="section-title">
                <b>奇遇笔记</b>
                <span>{notes.length} 篇</span>
              </div>
              {notes.length === 0 ? (
                <p className="empty-note">还没有带回笔记。</p>
              ) : (
                <div className="cz-special-notes">
                  {notes.map((note) => (
                    <article className="cz-special-note" key={note.id}>
                      <b>{note.title}</b>
                      <p>{note.text}</p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        );
      })}
      <button className="btn wide" onClick={close}>合上</button>
    </div>
  );
}
