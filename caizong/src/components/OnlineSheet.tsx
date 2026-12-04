import { useEffect, useState } from 'react';
import { useOnline, refreshCommunity } from '../game/online';
import { SocialSheet } from '../features/social/SocialSheet';
import { WallTab } from '../features/social/WallTab';
import { Sheet } from './Sheet';
import { CloudIcon, CloudOffIcon } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}

type TabKey = 'status' | 'leaderboard' | 'friends' | 'wall';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'status', label: '状态' },
  { key: 'leaderboard', label: '排行' },
  { key: 'friends', label: '好友' },
  { key: 'wall', label: '全服墙' },
];

export function OnlineSheet({ open, onClose, notify }: Props) {
  const status = useOnline((s) => s.status);
  const error = useOnline((s) => s.error);
  const leaderboard = useOnline((s) => s.leaderboard);
  const feed = useOnline((s) => s.feed);
  const [tab, setTab] = useState<TabKey>('status');

  useEffect(() => {
    if (open) {
      void refreshCommunity();
      setTab('status');
    }
  }, [open]);

  const online = status === 'online';

  return (
    <Sheet open={open} onClose={onClose} title="在线小院" wide>
      <div className={`online-status ${online ? 'online' : 'offline'}`}>
        {online ? <CloudIcon size={22} /> : <CloudOffIcon size={22} />}
        <div>
          <b>{online ? '已连线' : status === 'connecting' ? '连接中…' : '未连线'}</b>
          <small>{online ? '存档自动同步' : error ?? '请从主程序「养成」重新进入'}</small>
        </div>
      </div>

      {online && (
        <>
          <div className="online-seg-tabs" role="tablist" aria-label="在线小院分区">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                className={`online-seg-tab ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'status' && (
            <>
              <section className="online-section">
                <h4>全服动态</h4>
                {feed.length === 0 ? (
                  <p className="empty-note">今天还没有新鲜事。</p>
                ) : (
                  <ul className="feed-list">
                    {feed.map((row) => (
                      <li key={row.id}>
                        <b>{row.playerName}</b>
                        <span>{row.text}</span>
                        <time>{new Date(row.createdAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {tab === 'leaderboard' && (
            <section className="online-section">
              <h4>小院排行</h4>
              {leaderboard.length === 0 ? (
                <p className="empty-note">还没有人上榜，先收几张明信片吧。</p>
              ) : (
                <ol className="leaderboard-list">
                  {leaderboard.map((row) => (
                    <li key={`${row.rank}-${row.name}`}>
                      <span className="rank">{row.rank}</span>
                      <b>{row.name}</b>
                      <span>{row.postcards} 张 · Lv{row.shopLevel}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}

          {tab === 'friends' && <SocialSheet notify={notify} close={onClose} />}

          {tab === 'wall' && <WallTab notify={notify} />}
        </>
      )}
    </Sheet>
  );
}
