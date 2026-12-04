import { useEffect, useState } from 'react';
import { POSTCARD_BY_ID } from '../../game/data';
import { useSocial, fetchWall, postWall, toggleLike, fetchComments, postComment, reportPost, cleanText } from './store';
import { useGame } from '../../game/store';
import { RarityTag } from '../../components/RarityTag';
import { HeartIcon, PinIcon } from '../../components/Icons';

interface Props {
  notify: (msg: string) => void;
}

function stamp(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function WallTab({ notify }: Props) {
  const wall = useSocial((s) => s.wall);
  const postcards = useGame((s) => s.postcards);
  const [cardId, setCardId] = useState('');
  const [text, setText] = useState('');
  const [comments, setComments] = useState<Record<number, { rows: import('./store').WallComment[]; open: boolean }>>({});

  useEffect(() => {
    void fetchWall();
  }, []);

  const openComments = async (postId: number) => {
    const entry = comments[postId];
    if (entry?.open) {
      setComments((c) => ({ ...c, [postId]: { ...entry, open: false } }));
      return;
    }
    const rows = await fetchComments(postId);
    setComments((c) => ({ ...c, [postId]: { rows, open: true } }));
  };

  return (
    <div className="cz-social-wall">
      <div className="cz-social-block">
        <h4>发布到全服墙 <PinIcon size={14} /></h4>
        <select className="text-input" value={cardId} onChange={(e) => setCardId(e.target.value)} aria-label="选择明信片">
          <option value="">选一张已拥有的明信片</option>
          {postcards.map((id) => {
            const def = POSTCARD_BY_ID.get(id);
            return (
              <option key={id} value={id}>
                {def ? `${def.title}（${def.rarity}）` : id}
              </option>
            );
          })}
        </select>
        <textarea
          className="text-input"
          rows={2}
          maxLength={80}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="写一句话，80 字内（每天只能发一条）"
          aria-label="帖子文字"
        />
        <button
          className="btn small"
          disabled={!cardId || !text.trim()}
          onClick={async () => {
            if (await postWall(cardId, cleanText(text, 80))) {
              notify('已贴到全服墙上');
              setCardId('');
              setText('');
            }
          }}
        >
          发布
        </button>
      </div>

      {wall.length === 0 ? (
        <p className="empty-note">墙上还空着，贴一张你的明信片吧。</p>
      ) : (
        <ul className="cz-wall-feed">
          {wall.map((p) => {
            const def = POSTCARD_BY_ID.get(p.postcardId);
            const entry = comments[p.id];
            return (
              <li key={p.id} className="cz-wall-item">
                <img className="cz-wall-thumb" src={`assets/postcards/thumbs/${p.postcardId}.webp`} alt="" draggable={false} />
                <div className="cz-wall-main">
                  <div className="cz-wall-head">
                    <b>{p.playerName}</b>
                    {def && <RarityTag rarity={def.rarity} />}
                    <time>{stamp(p.createdAt)}</time>
                  </div>
                  <p className="cz-wall-text">{p.text}</p>
                  {def && <p className="cz-wall-card">{def.title} · {def.region}</p>}
                  <div className="cz-wall-actions">
                    <button
                      className={`btn tiny ${p.likedByMe ? 'liked' : ''}`}
                      aria-label={p.likedByMe ? '取消点赞' : '点赞'}
                      onClick={() => void toggleLike(p.id, p.likedByMe)}
                    >
                      <HeartIcon size={13} />
                      {p.likes}
                    </button>
                    <button className="btn tiny" onClick={() => void openComments(p.id)}>
                      {entry?.open ? '收起评论' : `${p.comments} 评论`}
                    </button>
                    <button
                      className="btn tiny danger"
                      onClick={() => {
                        void reportPost(p.id).then((ok) => {
                          if (ok) notify('已举报，3 人举报会下架');
                        });
                      }}
                    >
                      举报
                    </button>
                  </div>
                  {entry?.open && (
                    <div className="cz-wall-comments">
                      {entry.rows.length === 0 ? (
                        <p className="empty-note">还没有评论。</p>
                      ) : (
                        <ul>
                          {entry.rows.map((c) => (
                            <li key={c.id}>
                              <b>{c.playerName}</b>
                              <span>{c.text}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="cz-wall-comment-row">
                        <input
                          className="text-input"
                          maxLength={80}
                          placeholder="说点什么（80 字内）"
                          aria-label="评论"
                          onKeyDown={(e) => {
                            if (e.key !== 'Enter') return;
                            const value = cleanText((e.target as HTMLInputElement).value, 80);
                            if (!value) return;
                            void postComment(p.id, value).then((ok) => {
                              if (ok) {
                                notify('评论已发出');
                                void openComments(p.id);
                              }
                            });
                            (e.target as HTMLInputElement).value = '';
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
