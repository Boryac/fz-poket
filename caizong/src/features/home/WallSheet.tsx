// 明信片墙 Sheet：3 格当前陈列 + 「更换」选已拥有明信片 + 点击看故事。
import { useState } from 'react';
import { albumName, POSTCARD_BY_ID, POSTCARDS } from '../../game/data';
import { useGame } from '../../game/store';
import { registerSheet } from '../slots';
import { setWallSlot, WALL_SLOT_COUNT, type SetWallSlotResult } from './logic';
import { RarityTag } from '../../components/RarityTag';

interface SheetProps {
  notify: (msg: string) => void;
  close: () => void;
}

/** 明信片选择列表：只列已拥有且未上墙的（复用 postcard-grid 视觉，样式自写）。 */
function WallPicker({ onPick }: { onPick: (postcardId: string) => void }) {
  const postcards = useGame((s) => s.postcards);
  const wall = useGame((s) => s.wall ?? [null, null, null]);
  const available = POSTCARDS.filter((p) => postcards.includes(p.id) && !wall.includes(p.id));
  if (available.length === 0) {
    return <p className="cz-home-empty">明信片都挂在墙上了，先出门再收新的吧。</p>;
  }
  return (
    <div className="cz-home-postcard-grid">
      {available.map((def, i) => (
        <button
          key={def.id}
          className="cz-home-pick"
          style={{ transform: `rotate(${((i % 5) - 2) * 0.8}deg)` }}
          onClick={() => onPick(def.id)}
          aria-label={def.title}
        >
          <span className="cz-home-pick-frame">
            <img src={`assets/postcards/thumbs/${def.id}.webp`} alt="" draggable={false} loading="lazy" />
            <RarityTag rarity={def.rarity} className="cz-home-pick-rarity" />
          </span>
          <span className="cz-home-pick-name">{def.title}</span>
          <span className="cz-home-pick-region">{def.region} · {def.season}</span>
        </button>
      ))}
    </div>
  );
}

/** 已陈列格的详情：缩略图 + 标题 + 故事。 */
function WallStory({ postcardId, onBack }: { postcardId: string; onBack: () => void }) {
  const def = POSTCARD_BY_ID.get(postcardId);
  if (!def) return null;
  return (
    <div className="cz-home-wall-story">
      <div className="cz-home-wall-story-frame">
        <img src={`assets/postcards/${def.id}.webp`} alt={def.title} draggable={false} />
      </div>
      <div className="cz-home-wall-story-head">
        <h3>{def.title}</h3>
        <RarityTag rarity={def.rarity} />
      </div>
      <div className="cz-home-chip-row">
        <span className="cz-home-chip">{def.region}</span>
        <span className="cz-home-chip">{def.season}</span>
        <span className="cz-home-chip">{albumName(def.album)}</span>
      </div>
      <p className="cz-home-wall-story-text">{def.story}</p>
      <button className="btn small" onClick={onBack}>换一张看看</button>
    </div>
  );
}

export function WallSheet({ notify, close }: SheetProps) {
  const wall = useGame((s) => s.wall ?? [null, null, null]);
  const [editing, setEditing] = useState<number | null>(null);
  const [story, setStory] = useState<string | null>(null);
  const transact = useGame((s) => s.transact);

  if (story !== null) {
    return (
      <>
        <WallStory postcardId={story} onBack={() => setStory(null)} />
        <button className="btn small" onClick={close}>合上</button>
      </>
    );
  }

  const place = (index: number, postcardId: string) => {
    const result: SetWallSlotResult = setWallSlot({ wall, postcards: useGame.getState().postcards }, index, postcardId);
    if (result.ok) {
      transact(() => ({ wall: result.wall }));
      setEditing(null);
      notify(`《${POSTCARD_BY_ID.get(postcardId)?.title ?? '明信片'}》挂上墙了`);
    } else {
      notify(result.reason);
    }
  };

  const remove = (index: number) => {
    const result: SetWallSlotResult = setWallSlot({ wall, postcards: useGame.getState().postcards }, index, null);
    if (result.ok) {
      transact(() => ({ wall: result.wall }));
      notify('取下来了');
    } else {
      notify(result.reason);
    }
  };

  return (
    <div className="cz-home-wall">
      <div className="cz-home-wall-slots">
        {wall.map((id, i) => {
          const def = id ? POSTCARD_BY_ID.get(id) : null;
          return (
            <div className={`cz-home-wall-slot ${id ? 'filled' : 'empty'}`} key={i}>
              {def ? (
                <button className="cz-home-wall-thumb" onClick={() => setStory(id)} aria-label={`查看《${def.title}》`}>
                  <span className="cz-home-wall-thumb-frame">
                    <img src={`assets/postcards/thumbs/${def.id}.webp`} alt="" draggable={false} />
                    <RarityTag rarity={def.rarity} className="cz-home-wall-rarity" />
                  </span>
                  <span className="cz-home-wall-thumb-name">{def.title}</span>
                </button>
              ) : (
                <span className="cz-home-wall-empty-slot">挂一张</span>
              )}
              <button
                className="cz-home-wall-change"
                onClick={() => setEditing(i)}
                disabled={editing !== null && editing !== i}
                aria-label={`更换第 ${i + 1} 格`}
              >
                {def ? '更换' : '挑选'}
              </button>
              {def && editing !== i && (
                <button className="cz-home-wall-remove" onClick={() => remove(i)} aria-label={`取下《${def.title}》`}>
                  取下
                </button>
              )}
            </div>
          );
        })}
      </div>
      <p className="cz-home-wall-hint">已陈列 {wall.filter(Boolean).length} / {WALL_SLOT_COUNT} 张 · 墙越满，访客回礼越丰厚。</p>
      {editing !== null && (
        <>
          <p className="cz-home-wall-picker-title">挑一张挂到第 {editing + 1} 格</p>
          <WallPicker
            onPick={(postcardId) => {
              place(editing, postcardId);
            }}
          />
          <button className="btn small" onClick={() => setEditing(null)}>先不换了</button>
        </>
      )}
    </div>
  );
}

registerSheet({ id: 'wall', title: '明信片墙', wide: true, component: WallSheet });
