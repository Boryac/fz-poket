import { COMMON_CARD_BY_ID, FRIENDS, ITEMS, POSTCARD_BY_ID, SPECIAL_NOTE_BY_ID } from '../game/data';
import type { Journey, LootEntry, MailDelivery } from '../game/types';
import { Sheet } from './Sheet';
import { RarityTag } from './RarityTag';
import { BookIcon, DustIcon, FragmentIcon } from './Icons';

interface Props {
  open: boolean;
  loot: LootEntry[];
  journey: Journey | null;
  mail: MailDelivery[];
  onClose: () => void;
}

export function ReturnSheet({ open, loot, journey, mail, onClose }: Props) {
  const letters = [...mail].sort((a, b) => a.arrivedAt - b.arrivedAt);
  return (
    <Sheet open={open} onClose={onClose} title="菜总回来啦" wide>
      <div className="return-head">
        <img src="assets/caizong-v1/character/caizong_return.webp" alt="菜总" draggable={false} />
      </div>

      {journey && journey.steps.length > 0 && (
        <section className="return-journey">
          <div className="section-title">
            <b>手记</b>
            <span>
              {journey.reached ? '抵达' : '折返'}
              {journey.companionId ? ` · ${FRIENDS[journey.companionId].name}` : ''}
              {journey.soaked ? ' · 遇雨' : ''}
            </span>
          </div>
          <ol className="journey-timeline">
            {journey.steps.map((step, i) => (
              <li className={`kind-${step.kind}`} key={`${step.at}-${i}`}>
                <span className="log-dot" />
                <div>
                  <b>{step.title}</b>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {letters.length > 0 && (
        <section className="return-mail">
          <div className="section-title">
            <b>寄回</b>
            <span>{letters.length} 张</span>
          </div>
          <div className="return-mail-list">
            {letters.map((letter) => {
              const card = POSTCARD_BY_ID.get(letter.postcardId);
              if (!card) return null;
              return (
                <div className="loot-item" key={letter.id}>
                  <img className="loot-mail-img" src={`assets/postcards/thumbs/${card.id}.webp`} alt={card.title} draggable={false} />
                  <div className="loot-main">
                    <b>{card.title}</b>
                    <small>{card.region}</small>
                  </div>
                  <div className="loot-side"><RarityTag rarity={card.rarity} /></div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="loot-list">
        {loot.map((entry, i) => {
          if (entry.kind === 'postcard' && entry.postcardId) {
            const p = POSTCARD_BY_ID.get(entry.postcardId);
            if (!p) return null;
            return (
              <div className={`loot-item postcard-loot ${p.rarity === 'UR' || p.rarity === 'SSR' ? 'shiny' : ''}`} key={i}>
                <img src={`assets/postcards/thumbs/${p.id}.webp`} alt={p.title} draggable={false} />
                <div className="loot-main">
                  <b>{p.title}</b>
                  <small>{p.region} · {p.season}</small>
                </div>
                <div className="loot-side">
                  {entry.isNew && <span className="new-chip">新</span>}
                  <RarityTag rarity={p.rarity} />
                </div>
              </div>
            );
          }
          if (entry.kind === 'dust') {
            return (
              <div className="loot-item" key={i}>
                <span className="loot-icon"><DustIcon size={24} /></span>
                <div className="loot-main"><b>坊巷尘</b></div>
                <div className="loot-side"><b>+{entry.amount}</b></div>
              </div>
            );
          }
          if (entry.kind === 'fragment') {
            return (
              <div className="loot-item" key={i}>
                <span className="loot-icon"><FragmentIcon size={22} /></span>
                <div className="loot-main"><b>碎片</b></div>
                <div className="loot-side"><b>+{entry.amount}</b></div>
              </div>
            );
          }
          if (entry.kind === 'card' && entry.cardId) {
            const card = COMMON_CARD_BY_ID.get(entry.cardId);
            if (!card) return null;
            return (
              <div className="loot-item" key={i}>
                <img className="loot-card-img" src={card.img} alt={card.name} draggable={false} />
                <div className="loot-main"><b>{card.name}</b></div>
              </div>
            );
          }
          if (entry.kind === 'item' && entry.itemId) {
            return (
              <div className="loot-item" key={i}>
                <span className="loot-icon"><BookIcon size={22} /></span>
                <div className="loot-main"><b>{ITEMS[entry.itemId].name}</b></div>
                <div className="loot-side"><span className="new-chip">新</span></div>
              </div>
            );
          }
          if (entry.kind === 'diary') {
            return (
              <div className="loot-item diary-loot" key={i}>
                <span className="loot-icon"><BookIcon size={22} /></span>
                <div className="loot-main"><b>日记</b><small>{entry.diaryText}</small></div>
              </div>
            );
          }
          if (entry.kind === 'note' && entry.noteId) {
            const note = SPECIAL_NOTE_BY_ID.get(entry.noteId);
            if (!note) return null;
            return (
              <div className="loot-item diary-loot special-note-loot" key={i}>
                <span className="loot-icon"><BookIcon size={22} /></span>
                <div className="loot-main"><b>{note.title}</b><small>{note.text}</small></div>
                <div className="loot-side"><span className="new-chip">新</span></div>
              </div>
            );
          }
          return null;
        })}
      </div>

      <button type="button" className="btn primary big" onClick={onClose}>收下</button>
    </Sheet>
  );
}
