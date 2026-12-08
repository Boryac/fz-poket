import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CARDS, cardThumbUrl, getCard } from '@/data/cards';
import { computeSynergies, SYNERGIES, SYNERGY_MAP } from '@/data/synergies';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { SPRING_UI, battleHaptic, usePrefersReducedMotion } from './battleMotion';

export function BattleLoadoutBuilder({
  ownedCounts,
  loadoutCardIds,
  onToggleCard,
  onClear,
  section = 'all',
}: {
  ownedCounts: Map<string, number>;
  loadoutCardIds: string[];
  onToggleCard: (cardDefId: string) => void;
  onClear: () => void;
  section?: 'all' | 'board' | 'pool';
}) {
  const [tagFilter, setTagFilter] = useState<string>('all');
  const reduced = usePrefersReducedMotion();

  const slotCards = useMemo(
    () =>
      loadoutCardIds
        .filter((id) => (ownedCounts.get(id) ?? 0) > 0)
        .map((id) => getCard(id))
        .filter((c): c is NonNullable<typeof c> => !!c),
    [loadoutCardIds, ownedCounts],
  );

  const activeSynergies = useMemo(
    () => computeSynergies(slotCards.map((c) => c.tags ?? [])),
    [slotCards],
  );

  const ownedCards = useMemo(() => {
    return CARDS.filter(
      (c) => (ownedCounts.get(c.id) ?? 0) > 0 && (tagFilter === 'all' || (c.tags ?? []).includes(tagFilter)),
    );
  }, [ownedCounts, tagFilter]);

  const handleToggle = (cardDefId: string) => {
    battleHaptic.tap();
    onToggleCard(cardDefId);
  };

  const renderBoard = () => (
    <>
      <div className="battle-panel-head">
        <div className="battle-panel-title">
          <span className="battle-step-num">2</span>
          <h2>助战阵型（5格羁绊）</h2>
        </div>
        <button type="button" className="battle-clear-btn" onClick={onClear} disabled={loadoutCardIds.length === 0}>
          清空
        </button>
      </div>
      <p className="battle-panel-sub">阵型卡牌仅提供羁绊效果，战败不会被清除</p>

      <div className="battle-slots-row">
        {[0, 1, 2, 3, 4].map((idx) => {
          const card = slotCards[idx];
          return (
            <motion.button
              key={idx}
              type="button"
              layout={!reduced}
              transition={SPRING_UI}
              whileTap={reduced ? undefined : { scale: 0.95 }}
              className={`battle-slot ${card ? 'filled' : 'empty'}`}
              onClick={() => card && handleToggle(card.id)}
              title={card ? `点击卸下 ${card.name}` : `空卡槽 ${idx + 1}`}
            >
              {card ? (
                <motion.div
                  key={card.id}
                  initial={reduced ? false : { scale: 1.08, opacity: 0.7 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={SPRING_UI}
                  style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}
                >
                  <img src={cardThumbUrl(card)} alt={card.name} draggable={false} />
                  <span className="battle-slot-name">{card.name}</span>
                  <div className="battle-slot-tags">
                    {(card.tags ?? []).slice(0, 2).map((t) => (
                      <em key={t}>{SYNERGY_MAP.get(t)?.name.slice(0, 2) ?? t}</em>
                    ))}
                  </div>
                </motion.div>
              ) : (
                <span className="battle-slot-plus">+{idx + 1}</span>
              )}
            </motion.button>
          );
        })}
      </div>

      {activeSynergies.length > 0 && (
        <div className="battle-synergy-bar">
          {activeSynergies.map(({ meta, count, level }) => (
            <motion.div
              key={`${meta.id}-${level}`}
              initial={reduced ? false : { scale: level > 0 ? 1.06 : 1 }}
              animate={{ scale: 1 }}
              transition={SPRING_UI}
              className={`battle-synergy-pill ${level === 4 ? 'lvl4' : level === 2 ? 'lvl2' : ''}`}
              title={level === 4 ? meta.desc4 : meta.desc2}
            >
              <strong>{meta.name}</strong>
              <span>{count}/{level >= 4 ? 4 : 2}</span>
              {level > 0 && <small>{level === 4 ? meta.desc4 : meta.desc2}</small>}
            </motion.div>
          ))}
        </div>
      )}
    </>
  );

  const renderPool = () => (
    <>
      <div className="battle-tag-filters" role="group" aria-label="按羁绊标签筛选">
        <button type="button" className={tagFilter === 'all' ? 'active' : ''} onClick={() => setTagFilter('all')}>
          全部
        </button>
        {SYNERGIES.map((s) => (
          <button key={s.id} type="button" className={tagFilter === s.id ? 'active' : ''} onClick={() => setTagFilter(s.id)}>
            {s.name}
          </button>
        ))}
      </div>

      <div className="battle-card-grid">
        {ownedCards.map((card) => {
          const equipped = loadoutCardIds.includes(card.id);
          return (
            <button
              key={card.id}
              type="button"
              className={`battle-card-tile ${equipped ? 'selected' : ''}`}
              onClick={() => handleToggle(card.id)}
            >
              <div style={{ position: 'relative' }}>
                <img src={cardThumbUrl(card)} alt={card.name} loading="lazy" decoding="async" draggable={false} />
                <span className="battle-card-rarity"><RarityBadge rarity={card.rarity} /></span>
                {equipped && <span className="battle-card-picked">已上阵</span>}
              </div>
              <div className="battle-card-meta-bar">
                <b>{card.name}</b>
                <small>{(card.tags ?? []).map((t) => SYNERGY_MAP.get(t)?.name.slice(0, 2) ?? t).join('·')}</small>
              </div>
            </button>
          );
        })}
        {ownedCards.length === 0 && <p className="battle-empty">暂无符合该标签的已拥有卡牌</p>}
      </div>
    </>
  );

  if (section === 'board') {
    return <section className="battle-glass-card battle-prep-panel">{renderBoard()}</section>;
  }

  if (section === 'pool') {
    return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{renderPool()}</div>;
  }

  return (
    <section className="battle-glass-card battle-prep-panel">
      {renderBoard()}
      {renderPool()}
    </section>
  );
}
