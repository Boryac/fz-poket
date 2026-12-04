// 月度回顾：本月两数字摘要卡 + 月份切换统计页 + 全服动态分享。
import { useMemo, useState } from 'react';
import { useGame } from '../../game/store';
import { useOnline } from '../../game/online';
import { postFeedEvent } from '../../game/online';
import { CalendarIcon } from '../../components/Icons';
import { reviewSummary, shareText } from './logic';
import './collection.css';

function monthLabel(month: string): string {
  return `${Number(month.split('-')[1])} 月`;
}

export function ReviewSheet({ notify, close }: { notify: (msg: string) => void; close: () => void }) {
  const monthly = useGame((s) => s.monthly);
  const archive = useGame((s) => s.monthlyArchive ?? []);
  const online = useOnline((s) => s.status);
  const [month, setMonth] = useState<string | null>(null);
  const [shared, setShared] = useState(false);

  const months = useMemo(() => {
    const list = [{ month: monthly?.month ?? '', summary: monthly }, ...archive.map((a) => ({ month: a.month, summary: a }))];
    return list.slice(0, 13);
  }, [monthly, archive]);

  const current = month && month !== '' ? months.find((m) => m.month === month) ?? months[0] : months[0];
  const summary = current?.summary;
  const rows = summary ? reviewSummary(summary) : [];
  const text = summary ? shareText(summary, monthLabel(current.month)) : '';
  const offline = online !== 'online';

  const handleShare = () => {
    if (!summary || offline) return;
    void postFeedEvent('review', text).then(() => {
      setShared(true);
      notify('已分享到全服动态');
    });
  };

  return (
    <div className="cz-collection-review">
      <div className="cz-collection-review-months">
        {months.map((m) => (
          <button
            key={m.month}
            className={`cz-collection-month-chip ${current?.month === m.month ? 'active' : ''}`}
            onClick={() => setMonth(m.month)}
          >
            {monthLabel(m.month)}
          </button>
        ))}
      </div>

      {summary ? (
        <>
          <div className="cz-collection-review-nums">
            <div className="cz-collection-review-num">
              <span>出行</span>
              <b>{summary.trips}</b>
            </div>
            <div className="cz-collection-review-num">
              <span>明信片</span>
              <b>{summary.postcards}</b>
            </div>
            <div className="cz-collection-review-num">
              <span>新区县</span>
              <b>{summary.regions.length}</b>
            </div>
          </div>

          <div className="cz-collection-review-rows">
            {rows.map((row) => (
              <div key={row.key} className="cz-collection-review-row">
                <span>{row.label}</span>
                <b>{row.value}</b>
              </div>
            ))}
          </div>

          <div className="cz-collection-review-share">
            <p className="cz-collection-review-share-text">{text}</p>
            <button
              className={`btn primary wide ${shared ? 'done' : ''}`}
              disabled={offline}
              onClick={handleShare}
            >
              <CalendarIcon size={16} />
              {shared ? '已分享' : '分享到全服动态'}
            </button>
            {offline && <p className="cz-collection-hint">离线状态下暂不能分享，联网后即可发布。</p>}
          </div>
        </>
      ) : (
        <p className="empty-note">这个月还没有记录。</p>
      )}

      <button className="btn wide" onClick={close}>合上回顾</button>
    </div>
  );
}

export function ReviewPanel({ notify: _notify, openSheet }: { notify: (msg: string) => void; openSheet: (id: string) => void }) {
  const monthly = useGame((s) => s.monthly);
  const trips = monthly?.trips ?? 0;
  const postcards = monthly?.postcards ?? 0;

  return (
    <section className="cz-collection-review-panel">
      <div className="cz-collection-review-panel-head">
        <CalendarIcon size={22} />
        <b>月度回顾</b>
      </div>
      <div className="cz-collection-review-panel-nums">
        <span>
          <em>{trips}</em> 次出行
        </span>
        <span>
          <em>{postcards}</em> 张明信片
        </span>
      </div>
      <button className="btn small wide" onClick={() => openSheet('review')}>看回顾</button>
    </section>
  );
}
