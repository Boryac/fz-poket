import { useEffect, useRef, useState } from 'react';
import { albumName } from '../game/data';
import type { PostcardDef } from '../game/types';
import { PostcardCard } from './PostcardCard';
import { RarityTag } from './RarityTag';
import '../styles/scrapbook.css';

const friends = {
  小狐: /狐狸|小狐/,
  蜜蜂: /蜜蜂/,
  阿橘: /阿橘/,
  青蛙: /青蛙/,
  仓鼠: /仓鼠/,
  蜥蜴: /蜥蜴/,
  猫头鹰: /猫头鹰/,
  树懒: /树懒/,
};

export function TravelScrapbook({ cards, select }: { cards: PostcardDef[]; select: (p: PostcardDef) => void }) {
  const [filters, setFilters] = useState(['', '', '']);
  const [first, setFirst] = useState(0);
  const [reverse, setReverse] = useState(false);
  const [wide, setWide] = useState(() => matchMedia('(min-width: 760px)').matches);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppress = useRef(false);
  useEffect(() => {
    const mq = matchMedia('(min-width: 760px)');
    const update = () => setWide(mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const describes = (p: PostcardDef, name: string) =>
    /八位朋友/.test(p.story) || friends[name as keyof typeof friends].test(p.story);
  const choices = [
    [...new Set(cards.map((p) => p.region))],
    Object.keys(friends).filter((name) => cards.some((p) => describes(p, name))),
    [...new Set(cards.map((p) => p.rarity))],
  ];
  const [area, friend, rarity] = filters;
  const results = cards.filter(
    (p) => (!area || p.region === area) && (!friend || describes(p, friend)) && (!rarity || rarity === p.rarity),
  );
  const count = wide ? 8 : 4;
  const pages = Math.max(1, Math.ceil(results.length / count));
  const page = Math.min(pages - 1, Math.floor(first / count));
  function turn(dir: number) {
    setReverse(dir < 0);
    setFirst(Math.max(0, Math.min(pages - 1, page + dir)) * count);
  }
  return (
    <section className="cz-book" aria-label="福州旅行相册">
      <div className="cz-book-controls">
        {['地区', '伙伴', '稀有度'].map((title, i) => (
          <select
            key={title}
            aria-label={title}
            value={filters[i]}
            onChange={(event) => {
              setFilters(filters.map((f, j) => (i === j ? event.target.value : f)));
              setFirst(0);
            }}
          >
            <option value="">{title}</option>
            {choices[i].map((choice) => (
              <option key={choice}>{choice}</option>
            ))}
          </select>
        ))}
      </div>
      <div
        className="cz-binding"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          suppress.current = false;
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (start?.id === e.pointerId && Math.abs(e.clientX - start.x) > 12) {
            e.currentTarget.setPointerCapture(e.pointerId);
            suppress.current = true;
          }
        }}
        onPointerUp={(e) => {
          const start = drag.current;
          if (start?.id !== e.pointerId) return;
          drag.current = null;
          const dx = e.clientX - start.x;
          if (Math.abs(dx) > Math.max(42, Math.abs(e.clientY - start.y))) {
            suppress.current = true;
            turn(dx < 0 ? 1 : -1);
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onClickCapture={(e) => {
          if (e.detail && suppress.current) e.stopPropagation();
        }}
      >
        <div className={'cz-spread' + (reverse ? ' prev' : '')} key={page + '-' + filters.join('-')}>
          {Array.from({ length: wide ? 2 : 1 }, (_, leaf) => (
            <div className="cz-leaf" key={leaf}>
              <header>
                榕城拾光 <span>· {page * (count / 4) + leaf + 1} ·</span>
              </header>
              {Array.from({ length: 4 }, (_, i) => {
                const card = results[page * count + leaf * 4 + i];
                return card ? (
                  <PostcardCard def={card} key={card.id} index={i} onClick={() => select(card)} />
                ) : (
                  <div key={i} className="cz-blank">
                    {leaf === 0 && i === 0 ? (cards.length ? '未找到明信片' : '等第一封来信') : '✧'}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="cz-book-controls">
        <button disabled={!page} onClick={() => turn(-1)}>
          上一页
        </button>
        <span aria-live="polite">
          {page + 1} / {pages} · {results.length} 张
        </span>
        <button disabled={page + 1 >= pages} onClick={() => turn(1)}>
          下一页
        </button>
      </div>
    </section>
  );
}

export function TravelPrint({ card }: { card: PostcardDef }) {
  const [back, setBack] = useState(false);
  return (
    <div className="postcard-detail">
      <button type="button" className="cz-turn-print" aria-pressed={back} onClick={() => setBack(!back)}>
        <span className="cz-two-sides">
          <span className="cz-print-face">
            <img src={`assets/postcards/${card.id}.webp`} alt={card.title} draggable={false} />
          </span>
          <span className="cz-print-back" aria-hidden={!back}>
            <b>
              {card.region} · {card.season} · {albumName(card.album)}
            </b>
            <span className="postcard-story">{card.story}</span>
            <span className="postcard-sign">—— 菜总</span>
          </span>
        </span>
        <span className="cz-print-hint">{back ? '翻回照片' : '翻面读故事'}</span>
      </button>
      <div className="postcard-detail-head">
        <h3>{card.title}</h3>
        <RarityTag rarity={card.rarity} />
      </div>
    </div>
  );
}
