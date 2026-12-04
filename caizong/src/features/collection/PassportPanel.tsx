// 集章护照：图鉴页图章进度卡 + 13 区县章印册。
import { useGame } from '../../game/store';
import { useOnline } from '../../game/online';
import { PassportStampIcon } from '../../components/Icons';
import { passportProgress, stampList, type StampEntry } from './logic';
import './collection.css';

const TIER_LABEL: Record<1 | 2 | 3, string> = { 1: '近郊', 2: '中途', 3: '远途' };

function StampCard({ entry }: { entry: StampEntry | null }) {
  if (!entry) {
    return (
      <div className="cz-collection-stamp-card locked">
        <span className="cz-collection-stamp-silhouette">
          <PassportStampIcon size={30} />
        </span>
        <b className="cz-collection-stamp-name">？？？</b>
        <span className="cz-collection-stamp-tier">待探索</span>
      </div>
    );
  }
  const date = new Date(entry.firstAt);
  const dateText = `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  return (
    <div className="cz-collection-stamp-card">
      <span className="cz-collection-stamp-mark">
        <PassportStampIcon size={30} />
      </span>
      <b className="cz-collection-stamp-name">{entry.name}</b>
      <span className="cz-collection-stamp-meta">
        {dateText} · {entry.count} 次
      </span>
      <span className="cz-collection-stamp-tier">{TIER_LABEL[entry.tier]}</span>
    </div>
  );
}

export function PassportSheet({ notify: _notify, close }: { notify: (msg: string) => void; close: () => void }) {
  const stamps = useGame((s) => s.stamps ?? {});
  const progress = passportProgress(stamps);
  const list = stampList(stamps);

  return (
    <div className="cz-collection-passport">
      <div className="cz-collection-passport-head">
        <div className="cz-collection-passport-progress">
          <b>{progress.stamped}</b>
          <span>/ {progress.total} 区县已盖章</span>
        </div>
        <div className="cz-collection-passport-track">
          <span style={{ width: `${progress.total ? (progress.stamped / progress.total) * 100 : 0}%` }} />
        </div>
      </div>

      {progress.complete && (
        <div className="cz-collection-passport-banner">
          长卷《榕城风物》已展开 · 集齐十三区县
        </div>
      )}

      <div className="cz-collection-stamp-grid">
        {list.map((entry, i) => (
          <StampCard key={`${entry?.dest ?? i}`} entry={entry} />
        ))}
      </div>

      <p className="cz-collection-hint">到达目的地即盖章，章印按近郊 → 远途排列。</p>

      <button className="btn wide" onClick={close}>收好护照</button>
    </div>
  );
}

export function PassportPanel({ notify: _notify, openSheet }: { notify: (msg: string) => void; openSheet: (id: string) => void }) {
  const stamps = useGame((s) => s.stamps ?? {});
  const progress = passportProgress(stamps);
  const online = useOnline((s) => s.status);

  return (
    <section className="cz-collection-passport-panel">
      <div className="cz-collection-passport-panel-head">
        <PassportStampIcon size={22} />
        <b>集章护照</b>
      </div>
      <div className="cz-collection-passport-panel-nums">
        <span>
          <em>{progress.stamped}</em> 个区县已盖章
        </span>
        <span>
          <em>{stampList(stamps).filter(Boolean).reduce((sum, e) => sum + (e?.count ?? 0), 0)}</em> 次到达
        </span>
      </div>
      <button className="btn primary small wide" onClick={() => openSheet('passport')}>
        翻开护照
      </button>
      {online !== 'online' && <p className="cz-collection-hint">在线同步开启后，月度回顾可分享到全服动态。</p>}
    </section>
  );
}
