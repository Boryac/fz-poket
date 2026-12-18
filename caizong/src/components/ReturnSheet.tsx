import { useEffect, useState } from 'react';
import { TravelPrint } from './TravelScrapbook';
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
  return (
    <Sheet open={open} onClose={onClose} title="菜总回来啦" wide>
      <Homecoming loot={loot} mail={mail} journey={journey} onClose={onClose} />
    </Sheet>
  );
}

function Homecoming({ loot, mail, journey, onClose }: Omit<Props, 'open'>) {
  const [stage, setStage] = useState<'arrive' | 'unpack' | 'done'>(() =>
    matchMedia('(prefers-reduced-motion: reduce)').matches ? 'done' : 'arrive',
  );
  useEffect(() => {
    if (stage === 'done') return;
    const timer = window.setTimeout(
      () => setStage(stage === 'arrive' ? 'unpack' : 'done'),
      stage === 'arrive' ? 2400 : 2700,
    );
    return () => window.clearTimeout(timer);
  }, [stage]);
  const letters = [...mail].sort((a, b) => a.arrivedAt - b.arrivedAt);
  const postcards = [
    ...new Set([...loot.map((entry) => entry.postcardId), ...letters.map((letter) => letter.postcardId)]),
  ].flatMap((id) => (id ? (POSTCARD_BY_ID.get(id) ?? []) : []));
  const rare = postcards.some((p) => p.rarity === 'UR') || loot.some((e) => e.kind === 'note');
  const [index, setIndex] = useState(0);
  const souvenirs = loot.filter((e) => e.kind !== 'postcard').slice(0, 3);
  if (stage !== 'done') {
    return (
      <div className={'cz-welcome ' + stage}>
        <div className="cz-doorway">
          <img className="cz-traveller" src="assets/caizong-v1/character/caizong_front.webp" alt="菜总" />
          {journey?.companionId && (
            <img className="cz-pal" src={FRIENDS[journey.companionId].sprite} alt={FRIENDS[journey.companionId].name} />
          )}
          <button
            className="cz-unpack"
            aria-label="拆开旅行包"
            onClick={() => setStage(stage === 'arrive' ? 'unpack' : 'done')}
          >
            <span aria-hidden="true" />
          </button>
          <div className="cz-keepsakes">
            {stage === 'unpack' &&
              souvenirs.map((e, i) => (
                <span key={i} style={{ animationDelay: i * 240 + 'ms' }}>
                  {e.kind === 'dust' ? (
                    <>
                      <DustIcon /> +{e.amount}
                    </>
                  ) : e.kind === 'fragment' ? (
                    <>
                      <FragmentIcon /> +{e.amount}
                    </>
                  ) : e.itemId ? (
                    ITEMS[e.itemId].name
                  ) : e.cardId ? (
                    COMMON_CARD_BY_ID.get(e.cardId)?.name
                  ) : e.noteId ? (
                    SPECIAL_NOTE_BY_ID.get(e.noteId)?.title
                  ) : (
                    '日记'
                  )}
                </span>
              ))}
          </div>
          {stage === 'unpack' && postcards.length > 0 && (
            <img className="cz-peek" src={`assets/postcards/thumbs/${postcards[0].id}.webp`} alt="带回的明信片" />
          )}
        </div>
        <button className="btn primary big" onClick={() => setStage(stage === 'arrive' ? 'unpack' : 'done')}>
          {stage === 'arrive' ? '打开行囊' : '看看带回了什么'}
        </button>
        <button className="cz-skip" onClick={() => setStage('done')}>
          跳过
        </button>
      </div>
    );
  }
  return (
    <div className={rare ? 'cz-haul special' : 'cz-haul'}>
      {rare && <h3 className="cz-rare">✦ 榕城奇遇 ✦</h3>}
      {postcards.length > 0 && (
        <>
          <TravelPrint key={postcards[index].id} card={postcards[index]} />
          {postcards.length > 1 && (
            <div className="cz-book-controls">
              <button disabled={!index} onClick={() => setIndex(index - 1)}>
                上一张
              </button>
              <span>
                {index + 1} / {postcards.length}
              </span>
              <button disabled={index + 1 === postcards.length} onClick={() => setIndex(index + 1)}>
                下一张
              </button>
            </div>
          )}
        </>
      )}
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
                  <img
                    className="loot-mail-img"
                    src={`assets/postcards/thumbs/${card.id}.webp`}
                    alt={card.title}
                    draggable={false}
                  />
                  <div className="loot-main">
                    <b>{card.title}</b>
                    <small>{card.region}</small>
                  </div>
                  <div className="loot-side">
                    <RarityTag rarity={card.rarity} />
                  </div>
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
              <div
                className={`loot-item postcard-loot ${p.rarity === 'UR' || p.rarity === 'SSR' ? 'shiny' : ''}`}
                key={i}
              >
                <img src={`assets/postcards/thumbs/${p.id}.webp`} alt={p.title} draggable={false} />
                <div className="loot-main">
                  <b>{p.title}</b>
                  <small>
                    {p.region} · {p.season}
                  </small>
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
                <span className="loot-icon">
                  <DustIcon size={24} />
                </span>
                <div className="loot-main">
                  <b>坊巷尘</b>
                </div>
                <div className="loot-side">
                  <b>+{entry.amount}</b>
                </div>
              </div>
            );
          }
          if (entry.kind === 'fragment') {
            return (
              <div className="loot-item" key={i}>
                <span className="loot-icon">
                  <FragmentIcon size={22} />
                </span>
                <div className="loot-main">
                  <b>碎片</b>
                </div>
                <div className="loot-side">
                  <b>+{entry.amount}</b>
                </div>
              </div>
            );
          }
          if (entry.kind === 'card' && entry.cardId) {
            const card = COMMON_CARD_BY_ID.get(entry.cardId);
            if (!card) return null;
            return (
              <div className="loot-item" key={i}>
                <img className="loot-card-img" src={card.img} alt={card.name} draggable={false} />
                <div className="loot-main">
                  <b>{card.name}</b>
                </div>
              </div>
            );
          }
          if (entry.kind === 'item' && entry.itemId) {
            return (
              <div className="loot-item" key={i}>
                <span className="loot-icon">
                  <BookIcon size={22} />
                </span>
                <div className="loot-main">
                  <b>{ITEMS[entry.itemId].name}</b>
                </div>
                <div className="loot-side">
                  <span className="new-chip">新</span>
                </div>
              </div>
            );
          }
          if (entry.kind === 'diary') {
            return (
              <div className="loot-item diary-loot" key={i}>
                <span className="loot-icon">
                  <BookIcon size={22} />
                </span>
                <div className="loot-main">
                  <b>日记</b>
                  <small>{entry.diaryText}</small>
                </div>
              </div>
            );
          }
          if (entry.kind === 'note' && entry.noteId) {
            const note = SPECIAL_NOTE_BY_ID.get(entry.noteId);
            if (!note) return null;
            return (
              <div className="loot-item diary-loot special-note-loot" key={i}>
                <span className="loot-icon">
                  <BookIcon size={22} />
                </span>
                <div className="loot-main">
                  <b>{note.title}</b>
                  <small>{note.text}</small>
                </div>
                <div className="loot-side">
                  <span className="new-chip">新</span>
                </div>
              </div>
            );
          }
          return null;
        })}
      </div>

      <button type="button" className="btn primary big" onClick={onClose}>
        收下
      </button>
    </div>
  );
}
