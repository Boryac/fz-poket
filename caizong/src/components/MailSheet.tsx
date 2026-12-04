import { useEffect, useState } from 'react';
import { albumName, POSTCARD_BY_ID } from '../game/data';
import { useGame } from '../game/store';
import { Sheet } from './Sheet';
import { RarityTag } from './RarityTag';
import { MailIcon } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
}

function stamp(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function MailSheet({ open, onClose }: Props) {
  const mailbox = useGame((s) => s.mailbox);
  const readMail = useGame((s) => s.readMail);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (open) setSelected(null);
  }, [open]);

  const unread = mailbox.filter((letter) => !letter.read).length;
  const selectedCard = selected ? POSTCARD_BY_ID.get(mailbox.find((l) => l.id === selected)?.postcardId ?? '') : null;

  return (
    <Sheet
      open={open}
      onClose={() => {
        readMail();
        onClose();
      }}
      title="信箱"
      wide
    >
      <div className="mail-sheet">
        <div className="mail-summary">
          <MailIcon size={18} />
          <b>{mailbox.length} 封来信</b>
          <span>{unread > 0 ? `${unread} 封未读` : '都看过了'}</span>
        </div>

        {selectedCard && (
          <div className="mail-detail">
            <img src={`assets/postcards/${selectedCard.id}.webp`} alt={selectedCard.title} draggable={false} />
            <div className="mail-detail-head">
              <h3>{selectedCard.title}</h3>
              <RarityTag rarity={selectedCard.rarity} />
            </div>
            <div className="chip-row">
              <span className="chip">{selectedCard.region}</span>
              <span className="chip">{selectedCard.season}</span>
              <span className="chip">{albumName(selectedCard.album)}</span>
            </div>
            <p className="postcard-story">{selectedCard.story}</p>
            <p className="postcard-sign">—— 菜总</p>
          </div>
        )}

        {mailbox.length === 0 ? (
          <p className="empty-note">信箱还是空的。</p>
        ) : (
          <div className="mail-list">
            {mailbox.map((letter) => {
              const card = POSTCARD_BY_ID.get(letter.postcardId);
              if (!card) return null;
              return (
                <button
                  key={letter.id}
                  className={`mail-row ${letter.read ? '' : 'unread'}`}
                  onClick={() => {
                    setSelected(letter.id);
                    readMail(letter.id);
                  }}
                >
                  <img className="mail-thumb" src={`assets/postcards/thumbs/${card.id}.webp`} alt="" draggable={false} />
                  <span className="mail-main">
                    <b>{card.title}</b>
                    <small>{card.region} · {stamp(letter.arrivedAt)}</small>
                  </span>
                  <span className="mail-side">
                    {!letter.read && <span className="mail-unread-dot" />}
                    <RarityTag rarity={card.rarity} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}