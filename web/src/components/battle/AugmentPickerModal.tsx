import type { AugmentView } from '@/api/battle';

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
  return (
    <section className="battle-augment-panel">
      <div className="battle-augment-head">
        <span className={`battle-augment-tier ${augment.tier}`}>
          {augment.tier === 'gold' ? '金阶锦囊' : '银阶锦囊'} · {augment.stage === 'open' ? '开局初选' : '半场变阵'}
        </span>
        <span className="battle-augment-timer">{Math.max(0, Math.ceil(remainingSec))}s</span>
      </div>
      <h2>{chosen ? '已选定锦囊，等待对手…' : '选择一项本局强化'}</h2>
      <div className="battle-augment-grid">
        {augment.choices.map((c) => {
          const isSelected = augment.selectedId === c.id;
          return (
            <button
              key={c.id}
              type="button"
              disabled={chosen}
              className={`battle-augment-card ${c.tier} ${isSelected ? 'selected' : ''}`}
              onClick={() => onSelect(c.id)}
            >
              <strong>{c.name}</strong>
              <p>{c.desc}</p>
              {isSelected && <span className="battle-augment-picked">✓ 已选</span>}
            </button>
          );
        })}
      </div>
      <div className="battle-augment-foot">
        <button
          type="button"
          className="battle-clear-btn"
          disabled={chosen || augment.rerolled}
          onClick={onReroll}
        >
          {augment.rerolled ? '已使用免费刷新' : '免费刷新一次'}
        </button>
        <small>{augment.opponentSelected ? '对手已选定' : '对手思考中…'}</small>
      </div>
    </section>
  );
}
