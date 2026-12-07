import { useEffect, useState } from 'react';
import { fetchBattleLeaderboard, type BattleLeaderboardView } from '@/api/battle';

function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function prevMonthKey(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function BattleLeaderboardDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [month, setMonth] = useState(currentMonthKey);
  const [data, setData] = useState<BattleLeaderboardView | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchBattleLeaderboard(month)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, month]);

  if (!open) return null;

  return (
    <div className="battle-modal-backdrop" role="dialog" aria-modal="true" aria-label="月度对战排行榜">
      <div className="battle-lb-modal">
        <header className="battle-lb-head">
          <div>
            <h3>月度总分排行榜</h3>
            <small>每月 1 日 00:00 自动为上月前 10 名发放阶次卡包</small>
          </div>
          <button type="button" className="battle-icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </header>

        <div className="battle-lb-tabs">
          <button type="button" className={month === currentMonthKey() ? 'active' : ''} onClick={() => setMonth(currentMonthKey())}>
            本月 ({currentMonthKey()})
          </button>
          <button type="button" className={month === prevMonthKey() ? 'active' : ''} onClick={() => setMonth(prevMonthKey())}>
            上月 ({prevMonthKey()})
          </button>
        </div>

        {data?.rewardTiers && (
          <div className="battle-lb-tiers">
            {data.rewardTiers.map((t) => (
              <div key={t.rankLabel} className="battle-lb-tier-chip">
                <strong>{t.rankLabel}</strong>
                <span>{t.rewards.map((r) => `${r.packType}包×${r.count}`).join(' + ')}</span>
              </div>
            ))}
          </div>
        )}

        <div className="battle-lb-list">
          {loading && <p className="battle-lb-empty">加载中…</p>}
          {!loading && (!data || data.entries.length === 0) && (
            <p className="battle-lb-empty">本月暂无完赛记录，快去打一局吧！</p>
          )}
          {!loading && data?.entries.map((e) => (
            <div key={e.playerId} className={`battle-lb-row ${e.rank <= 3 ? `top-${e.rank}` : ''}`}>
              <span className="battle-lb-rank">{e.rank <= 3 ? ['🥇', '🥈', '🥉'][e.rank - 1] : `#${e.rank}`}</span>
              <div className="battle-lb-user">
                <strong>{e.displayName}</strong>
                <small>{e.wins}胜 / {e.matches}场</small>
              </div>
              <div className="battle-lb-score">
                <b>{e.totalScore} 分</b>
                {e.rewards && e.rewards.length > 0 && (
                  <small>{e.rewards.map((r) => `${r.packType}×${r.count}`).join(' ')}</small>
                )}
              </div>
            </div>
          ))}
        </div>

        {data && (
          <footer className="battle-lb-footer">
            <span>我的排名：{data.myRank > 0 ? `第 ${data.myRank} 名` : '未上榜'}</span>
            <span>本月总分：<b>{data.myScore}</b></span>
            {data.gapToTop10 > 0 && <small>距前 10 还差 {data.gapToTop10} 分</small>}
          </footer>
        )}
      </div>
    </div>
  );
}
