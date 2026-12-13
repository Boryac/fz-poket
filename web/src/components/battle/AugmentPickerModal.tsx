import { AnimatePresence, motion } from 'framer-motion';
import type { AugmentView } from '@/api/battle';
import { battleHaptic, cardFlipVariants, usePrefersReducedMotion } from './battleMotion';
import { emitBattleVfx } from './BattleVfxCanvas';
import { emitScreenImpact } from './BattleFxLayer';
import { battleSfx } from './battleSfx';

export function AugmentPickerModal({
  augment,
  remainingSec,
  onSelect,
  onReroll,
}: {
  augment: AugmentView;
  remainingSec: number;
  onSelect: (id: string) => void;
  onReroll: () => void;
}) {
  const chosen = !!augment.selectedId;
  const reduced = usePrefersReducedMotion();
  const variants = cardFlipVariants(reduced);
  const progressPct = Math.max(0, Math.min(100, (remainingSec / 12) * 100));
  const tierLabel =
    augment.tier === 'prismatic'
      ? '棱彩海克斯'
      : augment.tier === 'gold'
        ? '金阶锦囊'
        : '银阶锦囊';

  return (
    <section className={`battle-glass-card battle-augment-panel tier-${augment.tier}`} aria-label="海克斯强化三选一">
      <div className="battle-augment-head">
        <span className={`battle-augment-tier ${augment.tier}`}>
          {tierLabel} · {augment.stage === 'open' ? '开局初选' : '半场变阵'}
        </span>
        <span className="battle-augment-timer">{Math.max(0, Math.ceil(remainingSec))}s</span>
      </div>

      <div className="battle-augment-bar" aria-hidden>
        <i style={{ width: `${progressPct}%` }} />
      </div>

      <h2 className="battle-augment-title">{chosen ? '已选定强化，等待对手…' : '选择一项本局强化'}</h2>

      <div className="battle-augment-grid">
        <AnimatePresence mode="popLayout">
          {augment.choices.map((c, idx) => {
            const isSelected = augment.selectedId === c.id;
            const isDimmed = chosen && !isSelected;
            return (
              <motion.button
                key={c.id}
                type="button"
                disabled={chosen}
                custom={idx}
                variants={variants}
                initial="initial"
                animate="animate"
                exit="exit"
                whileHover={chosen || reduced ? undefined : { y: -3, scale: 1.02 }}
                whileTap={chosen || reduced ? undefined : { scale: 0.96 }}
                className={`battle-augment-card ${c.tier} ${isSelected ? 'selected' : ''} ${isDimmed ? 'dimmed' : ''}`}
                onClick={() => {
                  battleHaptic.accent();
                  if (c.tier === 'prismatic') {
                    emitBattleVfx({ type: 'prismaticFlash' });
                    emitScreenImpact('flash-prismatic');
                    battleSfx.prismatic();
                  } else {
                    emitScreenImpact('flash-gold');
                    battleSfx.buy();
                  }
                  onSelect(c.id);
                }}
              >
                <strong>{c.name}</strong>
                <p>{c.desc}</p>
                {isSelected && <span className="battle-augment-picked">✓ 已选</span>}
              </motion.button>
            );
          })}
        </AnimatePresence>
      </div>

      <div className="battle-augment-foot">
        <button
          type="button"
          className="battle-clear-btn"
          disabled={chosen || augment.rerolled}
          onClick={() => {
            battleHaptic.tap();
            battleSfx.shopRoll();
            onReroll();
          }}
        >
          {augment.rerolled ? '已使用免费刷新' : '免费刷新一次'}
        </button>
        <small>{augment.opponentSelected ? '对手已选定' : '对手思考中…'}</small>
      </div>
    </section>
  );
}
