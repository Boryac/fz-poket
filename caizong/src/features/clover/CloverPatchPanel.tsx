// 三叶草圃面板：生长进度、下一株倒计时、满仓提示、全部收取。
import { useGame } from '../../game/store';
import { useNow } from '../../hooks/useNow';
import { formatRemaining } from '../../game/logic';
import { CloverIcon } from '../../components/Icons';
import { InfoTip } from '../../components/InfoTip';
import { CLOVER_GROW_MS, CLOVER_PATCH_MAX, collectClover, nextCloverIn } from './logic';

interface Props {
  notify: (msg: string) => void;
}

export function CloverPatchPanel({ notify }: Props) {
  const now = useNow();
  const timeScale = useGame((s) => s.timeScale);
  const patch = useGame((s) => s.cloverPatch) ?? { amount: 0, updatedAt: now };
  const items = useGame((s) => s.items);

  const full = patch.amount >= CLOVER_PATCH_MAX;
  const remainMs = nextCloverIn(patch, now, timeScale);
  const progress = Math.min(1, Math.max(0, 1 - remainMs / (CLOVER_GROW_MS / Math.max(1, timeScale))));

  const harvestAll = () => {
    if (patch.amount <= 0) return;
    useGame.getState().transact((cur) => {
      const next = collectClover(cur.cloverPatch ?? { amount: 0, updatedAt: now }, cur.items);
      return next.amount > 0
        ? { cloverPatch: next.cloverPatch, items: next.items }
        : undefined;
    });
    notify(`收取四叶草 ×${patch.amount}，已放入背包`);
  };

  return (
    <section className="cz-clover-panel">
      <div className="cz-clover-head">
        <CloverIcon size={22} />
        <b>三叶草圃</b>
        <span className="cz-clover-count">{patch.amount}/{CLOVER_PATCH_MAX}</span>
        <InfoTip text={`每 3 游戏小时长 1 株，上限 ${CLOVER_PATCH_MAX} 株；收取后变成护身符四叶草，路上少遇挫折、更容易带回稀有明信片。`} label="三叶草圃" />
      </div>
      {!full && (
        <>
          <div className="cz-clover-bar" role="progressbar" aria-valuenow={patch.amount} aria-valuemin={0} aria-valuemax={CLOVER_PATCH_MAX}>
            <span style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="cz-clover-sub">
            {remainMs > 0 ? `下一株 ${formatRemaining(remainMs)}` : '这一株已经长好了'}
          </p>
        </>
      )}
      {full && <p className="cz-clover-full">已满，不再生长</p>}
      <button className="btn primary" disabled={patch.amount <= 0} onClick={harvestAll}>
        全部收取
      </button>
      {patch.amount > 0 && <p className="cz-clover-owned">背包四叶草 ×{items.clover ?? 0}</p>}
    </section>
  );
}
