// 图鉴：计数直接合入分段标签（去除顶部重复汇总文字），明信片采用手绘邮票相框网格。
import { useMemo, useState } from 'react';
import { albumName, POSTCARDS } from '../game/data';
import { albumProgress } from '../game/logic';
import { useGame } from '../game/store';
import { PostcardCard } from '../components/PostcardCard';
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
  const diaries = useGame((s) => s.diaries);
  const [tab, setTab] = useState<AlbumTab>('all');
  const [selected, setSelected] = useState<PostcardDef | null>(null);

  const owned = useMemo(() => new Set(postcards), [postcards]);
  const progress = useMemo(() => albumProgress(postcards), [postcards]);

  const tabs = useMemo(() => {
    const list: { key: AlbumTab; label: string; count: number }[] = [
      { key: 'all', label: '全部', count: postcards.length },
    ];
    if (progress.architecture.owned > 0) list.push({ key: 'architecture', label: '建筑', count: progress.architecture.owned });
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

      <Slot name="album" notify={notify} />

      {activeTab !== 'diary' ? (
        <>
          <div className="postcard-grid">
            {list.map((def, i) => (
              <PostcardCard key={def.id} def={def} index={i} onClick={() => setSelected(def)} />
            ))}
          </div>
          {list.length === 0 && <p className="empty-note">暂无明信片</p>}
        </>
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

      <Sheet open={!!selected} onClose={() => setSelected(null)} title="明信片" wide>
        {selected && (
          <div className="postcard-detail">
            <div className="postcard-detail-frame">
              <img src={`assets/postcards/${selected.id}.webp`} alt={selected.title} draggable={false} />
            </div>
            <div className="postcard-detail-head">
              <h3>{selected.title}</h3>
              <RarityTag rarity={selected.rarity} />
            </div>
            <div className="chip-row">
              <span className="chip">{selected.region}</span>
              <span className="chip">{selected.season}</span>
              <span className="chip">{albumName(selected.album)}</span>
            </div>
            <p className="postcard-story">{selected.story}</p>
            <p className="postcard-sign">—— 菜总</p>
          </div>
        )}
      </Sheet>
    </div>
  );
}
