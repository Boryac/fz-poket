import { useMemo, useState } from 'react';
import { POSTCARDS } from '../game/data';
import { albumProgress } from '../game/logic';
import { useGame } from '../game/store';
import { TravelPrint, TravelScrapbook } from '../components/TravelScrapbook';
import { setWallSlot } from '../features/home/logic';
import { Sheet } from '../components/Sheet';
import { Slot } from '../components/Slot';
import { RarityTag } from '../components/RarityTag';
import type { PostcardDef } from '../game/types';

interface AlbumProps {
  notify: (msg: string) => void;
}

type AlbumTab = 'all' | 'architecture' | 'taste' | 'special' | 'diary';

export function AlbumScreen({ notify }: AlbumProps) {
  const postcards = useGame((s) => s.postcards);
  const wall = useGame((s) => s.wall);
  const pin = (card: PostcardDef) => {
    const state = useGame.getState();
    const index = state.wall?.findIndex((id) => !id) ?? 0;
    if (index < 0) return notify('照片墙满了，先在小屋腾出一格吧');
    const result = setWallSlot(state, index, card.id);
    if (!result.ok) return notify(result.reason);
    state.transact(() => ({ wall: result.wall }));
    notify('明信片已挂到小屋');
  };
  const diaries = useGame((s) => s.diaries);
  const [tab, setTab] = useState<AlbumTab>('all');
  const [selected, setSelected] = useState<PostcardDef | null>(null);

  const owned = useMemo(() => new Set(postcards), [postcards]);
  const progress = useMemo(() => albumProgress(postcards), [postcards]);

  const tabs = useMemo(() => {
    const list: { key: AlbumTab; label: string; count: number }[] = [
      { key: 'all', label: '全部', count: postcards.length },
    ];
    if (progress.architecture.owned > 0)
      list.push({ key: 'architecture', label: '建筑', count: progress.architecture.owned });
    if (progress.taste.owned > 0) list.push({ key: 'taste', label: '味道', count: progress.taste.owned });
    if (progress.special.owned > 0) list.push({ key: 'special', label: '奇遇', count: progress.special.owned });
    list.push({ key: 'diary', label: '日记', count: diaries.length });
    return list;
  }, [postcards.length, progress.architecture.owned, progress.taste.owned, progress.special.owned, diaries.length]);

  const activeTab = tabs.some((t) => t.key === tab) ? tab : 'all';

  const list = useMemo(() => {
    if (activeTab === 'diary') return [];
    return POSTCARDS.filter((p) => owned.has(p.id) && (activeTab === 'all' || p.album === activeTab));
  }, [activeTab, owned]);

  return (
    <div className="screen album-screen with-subbar">
      {progress.finale.owned > 0 && (
        <div className="finale-banner">
          <RarityTag rarity="UR" /> 长卷《榕城风物》已展开
        </div>
      )}

      <div className="seg-tabs">
        {tabs.map((t) => (
          <button
            type="button"
            key={t.key}
            className={`seg-tab ${activeTab === t.key ? 'active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.count > 0 && <i>{t.count}</i>}
          </button>
        ))}
      </div>

      {activeTab !== 'diary' ? (
        <TravelScrapbook key={activeTab} cards={list} select={setSelected} />
      ) : (
        <div className="diary-list">
          {diaries.length === 0 && <p className="empty-note">暂无日记</p>}
          {diaries.map((d) => (
            <article className="diary-card" key={d.id}>
              <div className="diary-meta">
                <b>{d.regionName}</b>
                <span>{new Date(d.date).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}</span>
              </div>
              <p>{d.text}</p>
            </article>
          ))}
        </div>
      )}

      <Slot name="album" notify={notify} />
      <Sheet open={!!selected} onClose={() => setSelected(null)} title="明信片" wide>
        {selected && (
          <>
            <TravelPrint card={selected} />
            <button
              type="button"
              className="btn primary big"
              disabled={wall?.includes(selected.id)}
              onClick={() => pin(selected)}
            >
              {wall?.includes(selected.id) ? '已挂在小屋' : '挂到照片墙'}
            </button>
          </>
        )}
      </Sheet>
    </div>
  );
}
