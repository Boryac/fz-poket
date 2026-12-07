import { useMemo, useState } from 'react';
import { CARDS, cardThumbUrl, getCard } from '@/data/cards';
import { computeSynergies, SYNERGIES, SYNERGY_MAP } from '@/data/synergies';
import { RarityBadge } from '@/components/ui/RarityBadge';

export function BattleLoadoutBuilder({
  ownedCounts,
  loadoutCardIds,
  onToggleCard,
  onClear,
}: {
  ownedCounts: Map<string, number>;
  loadoutCardIds: string[];
  onToggleCard: (cardDefId: string) => void;
  onClear: () => void;
}) {
  const [tagFilter, setTagFilter] = useState<string>('all');

  const slotCards = useMemo(
    () => loadoutCardIds.map((id) => getCard(id)).filter((c): c is NonNullable<typeof c> => !!c),
    [loadoutCardIds],
  );

  const activeSynergies = useMemo(
    () => computeSynergies(slotCards.map((c) => c.tags ?? [])),
    [slotCards],
  );

  const ownedCards = useMemo(() => {
    return CARDS.filter((c) => (ownedCounts.get(c.id) ?? 0) > 0 && (tagFilter === 'all' || (c.tags ?? []).includes(tagFilter)));
  }, [ownedCounts, tagFilter]);

  return (
    <section className="battle-prep-section">
      <div className="battle-section-title">
        <span className="battle-step">2</span>
        <h2>助战阵型（5格羁绊）</h2>
        <span className="battle-section-en">SYNERGY BOARD</span>
      </div>

      <div className="battle-loadout-note">
        <span>阵型卡牌仅提供羁绊效果，<strong>战败不会被清除</strong></span>
        <button type="button" className="battle-clear-btn" onClick={onClear}>清空阵型</button>
      </div>

      <div className="battle-slots-row">
        {[0, 1, 2, 3, 4].map((idx) => {
          const card = slotCards[idx];
          return (
            <button
              key={idx}
              type="button"
              className={`battle-slot ${card ? 'filled' : 'empty'}`}
              onClick={() => card && onToggleCard(card.id)}
              title={card ? `点击卸下 ${card.name}` : `空卡槽 ${idx + 1}`}
            >
              {card ? (
                <>
                  <img src={cardThumbUrl(card)} alt={card.name} draggable={false} />
                  <span className="battle-slot-name">{card.name}</span>
                  <div className="battle-slot-tags">
                    {(card.tags ?? []).slice(0, 2).map((t) => (
                      <em key={t}>{SYNERGY_MAP.get(t)?.name.slice(0, 2) ?? t}</em>
                    ))}
                  </div>
                </>
              ) : (
                <span className="battle-slot-plus">+{idx + 1}</span>
              )}
            </button>
          );
        })}
      </div>

      {activeSynergies.length > 0 && (
        <div className="battle-synergy-bar">
          {activeSynergies.map(({ meta, count, level }) => (
            <div
              key={meta.id}
              className={`battle-synergy-pill ${level === 4 ? 'lvl4' : level === 2 ? 'lvl2' : 'inactive'}`}
              title={level === 4 ? meta.desc4 : meta.desc2}
            >
              <strong>{meta.name}</strong>
              <span>{count}/{level >= 4 ? 4 : 2}</span>
              {level > 0 && <small>{level === 4 ? meta.desc4 : meta.desc2}</small>}
            </div>
          ))}
        </div>
      )}

      <div className="battle-tag-filters">
        <button type="button" className={tagFilter === 'all' ? 'active' : ''} onClick={() => setTagFilter('all')}>全部</button>
        {SYNERGIES.map((s) => (
          <button key={s.id} type="button" className={tagFilter === s.id ? 'active' : ''} onClick={() => setTagFilter(s.id)}>
            {s.name}
          </button>
        ))}
      </div>

      <div className="battle-stake-grid battle-loadout-grid">
        {ownedCards.map((card) => {
          const equipped = loadoutCardIds.includes(card.id);
          return (
            <button
              key={card.id}
              type="button"
              className={`battle-stake-card ${equipped ? 'selected' : ''}`}
              onClick={() => onToggleCard(card.id)}
            >
              <img src={cardThumbUrl(card)} alt={card.name} draggable={false} />
              <RarityBadge rarity={card.rarity} />
              <span className="battle-stake-name">{card.name}</span>
              <span className="battle-stake-own">
                {(card.tags ?? []).map((t) => SYNERGY_MAP.get(t)?.name.slice(0, 2) ?? t).join('·')}
              </span>
              {equipped && <span className="battle-stake-pick">已上阵</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
