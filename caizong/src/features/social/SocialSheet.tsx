import { useEffect, useState } from 'react';
import { POSTCARD_BY_ID } from '../../game/data';
import { useGame } from '../../game/store';
import { useSocial, addFriend, removeFriend, postVisit, sendMail, fetchFriends, fetchMail, type FriendRow } from './store';
import { RarityTag } from '../../components/RarityTag';
import { CheckIcon, HeartIcon, MailIcon, UsersIcon } from '../../components/Icons';

interface Props {
  notify: (msg: string) => void;
  close: () => void;
}

/** 领取明信片：重复卡转 10 碎片（useGame.transact 入 postcards/fragments）。 */
export function claimMail(postcardId: string, notify: (m: string) => void): void {
  const s = useGame.getState();
  const owned = s.postcards.includes(postcardId);
  if (owned) {
    s.transact((cur) => ({
      fragments: (cur.fragments ?? 0) + 10,
      postcards: cur.postcards,
    }));
    notify(`《${POSTCARD_BY_ID.get(postcardId)?.title ?? postcardId}》已有，拆成 10 碎片`);
    return;
  }
  s.transact((cur) => ({
    postcards: [...cur.postcards, postcardId],
    stats: { ...cur.stats, postcards: (cur.stats?.postcards ?? 0) + 1 },
  }));
  notify(`收下《${POSTCARD_BY_ID.get(postcardId)?.title ?? postcardId}》`);
}

function stamp(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function SocialSheet({ notify, close }: Props) {
  // close 由宿主 Sheet 提供；社交内容在 OnlineSheet 的 seg-tab 内渲染，无需自行关闭
  void close;
  const friends = useSocial((s) => s.friends);
  const code = useSocial((s) => s.code);
  const visits = useSocial((s) => s.visits);
  const mail = useSocial((s) => s.mail);
  const error = useSocial((s) => s.error);
  const postcards = useGame((s) => s.postcards);
  const [input, setInput] = useState('');
  const [visitTarget, setVisitTarget] = useState<FriendRow | null>(null);
  const [visitMsg, setVisitMsg] = useState('');
  const [mailTo, setMailTo] = useState<FriendRow | null>(null);
  const [mailCard, setMailCard] = useState('');
  const [mailText, setMailText] = useState('');

  useEffect(() => {
    void fetchFriends();
    void fetchMail();
  }, []);

  const card = mailCard ? POSTCARD_BY_ID.get(mailCard) : null;

  return (
    <div className="cz-social">
      <div className="cz-social-block">
        <h4>我的好友码 <UsersIcon size={14} /></h4>
        <div className="cz-social-code-row">
          <code className="cz-social-code">{code || '生成中…'}</code>
          <button
            className="btn tiny"
            disabled={!code}
            onClick={() => {
              void navigator.clipboard?.writeText(code).then(
                () => notify('好友码已复制'),
                () => notify('复制失败，手动抄一下'),
              );
            }}
          >
            复制
          </button>
        </div>
        <div className="cz-social-add-row">
          <input
            className="text-input"
            value={input}
            placeholder="输入好友的 8 位好友码"
            maxLength={8}
            onChange={(e) => setInput(e.target.value.toUpperCase())}
            aria-label="好友码"
          />
          <button
            className="btn tiny"
            onClick={async () => {
              if (!input.trim()) return;
              if (await addFriend(input.trim())) {
                notify('已成为好友');
                setInput('');
              }
            }}
          >
            加好友
          </button>
        </div>
        {error && <p className="hint-small cz-social-error">{error}</p>}
        <p className="hint-small">好友码只用于加好友，和主程序账号无关，别发错。</p>
      </div>

      <div className="cz-social-block">
        <h4>好友（{friends.length}/20）</h4>
        {friends.length === 0 ? (
          <p className="empty-note">还没有好友，把你的好友码发给朋友吧。</p>
        ) : (
          <ul className="cz-social-friend-list">
            {friends.map((f) => (
              <li key={f.id}>
                <div className="cz-social-friend-main">
                  <b>{f.name}</b>
                  <span>Lv{f.shopLevel} · {f.postcards} 张明信片 · 心情 {f.mood}</span>
                </div>
                <div className="cz-social-friend-actions">
                  <button className="btn tiny" onClick={() => setVisitTarget(f)}>
                    串门
                  </button>
                  <button className="btn tiny" onClick={() => setMailTo(f)}>
                    寄明信片
                  </button>
                  <button
                    className="btn tiny danger"
                    onClick={async () => {
                      if (await removeFriend(f.id)) notify('已删除好友');
                    }}
                  >
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {visitTarget && (
        <div className="cz-social-block cz-social-overlay" role="dialog" aria-label={`${visitTarget.name}的小院`}>
          <div className="cz-social-overlay-head">
            <h4>{visitTarget.name}的小院</h4>
            <button className="icon-btn small" onClick={() => setVisitTarget(null)} aria-label="关闭">
              <CheckIcon size={16} />
            </button>
          </div>
          <div className="cz-social-yard">
            <p className="cz-social-yard-line">小店等级 Lv{visitTarget.shopLevel}</p>
            <div className="cz-social-wall-grid">
              {visitTarget.wall.map((id, i) =>
                id ? (
                  <img key={`${id}-${i}`} className="cz-social-wall-cell" src={`assets/postcards/thumbs/${id}.webp`} alt="" draggable={false} />
                ) : (
                  <span key={`empty-${i}`} className="cz-social-wall-cell cz-social-wall-empty" />
                ),
              )}
            </div>
            <p className="cz-social-yard-line">心情 {visitTarget.mood} · 明信片 {visitTarget.postcards} 张</p>
            <textarea
              className="text-input cz-social-visit-input"
              rows={2}
              maxLength={60}
              value={visitMsg}
              onChange={(e) => setVisitMsg(e.target.value)}
              placeholder={`给${visitTarget.name}留个脚印（60 字内）`}
              aria-label="留言"
            />
            <button
              className="btn small"
              disabled={!visitMsg.trim()}
              onClick={async () => {
                if (await postVisit(visitTarget.id, visitMsg)) {
                  notify('脚印已留下');
                  setVisitMsg('');
                  setVisitTarget(null);
                }
              }}
            >
              留下脚印
            </button>
          </div>
        </div>
      )}

      {mailTo && (
        <div className="cz-social-block cz-social-overlay" role="dialog" aria-label={`给${mailTo.name}寄明信片`}>
          <div className="cz-social-overlay-head">
            <h4>给{mailTo.name}寄明信片</h4>
            <button className="icon-btn small" onClick={() => setMailTo(null)} aria-label="关闭">
              <CheckIcon size={16} />
            </button>
          </div>
          <div className="cz-social-overlay-body">
            <select
              className="text-input"
              value={mailCard}
              onChange={(e) => setMailCard(e.target.value)}
              aria-label="选择明信片"
            >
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
            {card && (
              <div className="cz-social-mail-preview">
                <img src={`assets/postcards/thumbs/${card.id}.webp`} alt="" draggable={false} />
                <div>
                  <RarityTag rarity={card.rarity} />
                  <span>{card.title}</span>
                </div>
              </div>
            )}
            <textarea
              className="text-input"
              rows={2}
              maxLength={60}
              value={mailText}
              onChange={(e) => setMailText(e.target.value)}
              placeholder="写一句话附在明信片上（60 字内）"
              aria-label="附言"
            />
            <button
              className="btn small"
              disabled={!mailCard || !mailText.trim()}
              onClick={async () => {
                if (await sendMail(mailTo.id, mailCard, mailText)) {
                  notify('明信片已寄出');
                  setMailCard('');
                  setMailText('');
                  setMailTo(null);
                }
              }}
            >
              寄出
            </button>
          </div>
        </div>
      )}

      <div className="cz-social-block">
        <h4>收件箱 <MailIcon size={14} /></h4>
        {mail.length === 0 ? (
          <p className="empty-note">还没有收到明信片。</p>
        ) : (
          <ul className="cz-social-mail-list">
            {mail.map((m) => {
              const def = POSTCARD_BY_ID.get(m.postcardId);
              const claimed = m.claimedAt != null;
              return (
                <li key={m.id} className={claimed ? 'claimed' : ''}>
                  <div className="cz-social-mail-main">
                    <img className="cz-social-mail-thumb" src={`assets/postcards/thumbs/${m.postcardId}.webp`} alt="" draggable={false} />
                    <span className="cz-social-mail-text">
                      <b>{def?.title ?? m.postcardId}</b>
                      <small>{m.text}</small>
                      <time>{stamp(m.createdAt)}</time>
                    </span>
                  </div>
                  {claimed ? (
                    <span className="cz-social-mail-state">已领取</span>
                  ) : (
                    <button
                      className="btn tiny"
                      onClick={() => {
                        claimMail(m.postcardId, notify);
                        void fetchMail();
                      }}
                    >
                      领取
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="cz-social-block">
        <h4>收到的脚印 <HeartIcon size={14} /></h4>
        {visits.length === 0 ? (
          <p className="empty-note">还没有人来串门。</p>
        ) : (
          <ul className="cz-social-visit-list">
            {visits.map((v) => (
              <li key={v.id}>
                <b>{v.guestName}</b>
                <span>{v.message}</span>
                <time>{stamp(v.createdAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
