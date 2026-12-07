import { useEffect, useState } from 'react';
import { FRIENDS, ITEMS, MEALS, MEAL_ORDER, SEEDS, SEED_ORDER, isMealId } from '../game/data';
import { useGame, type FeedVisitorResult } from '../game/store';
import { Sheet } from './Sheet';
import { Slot } from './Slot';
import {
  CarrotIcon,
  CloverIcon,
  DustIcon,
  FoodIcon,
  FragmentIcon,
  HeartIcon,
  PumpkinIcon,
  SealIcon,
  SproutIcon,
  TeacupIcon,
} from './Icons';
import type { FeedId, SeedId } from '../game/types';

interface Props {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}

interface GreetResult {
  friendName: string;
  line: string;
  dust: number;
  fragments: number;
}

const SEED_ICON = { greens: SproutIcon, radish: CarrotIcon, pumpkin: PumpkinIcon } as const;

function feedIcon(id: FeedId, size = 20) {
  if (isMealId(id)) return <FoodIcon size={size} />;
  if (id === 'tea') return <TeacupIcon size={size} />;
  if (id === 'seal') return <SealIcon size={size} />;
  const Icon = SEED_ICON[id as SeedId];
  return <Icon size={size} />;
}

function feedName(id: FeedId): string {
  if (isMealId(id)) return MEALS[id].name;
  if (id === 'tea') return ITEMS.tea.name;
  if (id === 'seal') return ITEMS.seal.name;
  return SEEDS[id as SeedId].name;
}

export function VisitorSheet({ open, onClose, notify }: Props) {
  const visitor = useGame((s) => s.visitor);
  const pantry = useGame((s) => s.pantry);
  const meals = useGame((s) => s.meals);
  const items = useGame((s) => s.items);
  const greetVisitor = useGame((s) => s.greetVisitor);
  const feedVisitor = useGame((s) => s.feedVisitor);
  const dismissVisitor = useGame((s) => s.dismissVisitor);
  const [greetResult, setGreetResult] = useState<GreetResult | null>(null);
  const [feedResult, setFeedResult] = useState<FeedVisitorResult | null>(null);
  const clarity = useGame((s) => s.settings?.clarity ?? false);
  const tasteNotes = useGame((s) => s.tasteNotes);

  useEffect(() => {
    setGreetResult(null);
    setFeedResult(null);
  }, [visitor?.arrivedAt]);

  if (!visitor) return null;

  const friend = FRIENDS[visitor.friendId];
  const knownFavorite = clarity || tasteNotes?.[visitor.friendId]?.[friend.favorite] === 'like';
  const feedOptions = [...MEAL_ORDER, ...SEED_ORDER, 'tea', 'seal'] as FeedId[];
  const heldCount = (id: FeedId): number => {
    if (isMealId(id)) return meals[id] ?? 0;
    if (id === 'tea' || id === 'seal') return items[id] ?? 0;
    return pantry[id as SeedId] ?? 0;
  };
  const available = feedOptions
    .filter((id) => heldCount(id) > 0)
    .sort((a, b) => (knownFavorite && a === friend.favorite ? -1 : 0) - (knownFavorite && b === friend.favorite ? -1 : 0));

  const speech = feedResult?.line ?? greetResult?.line ?? null;

  return (
    <Sheet open={open} onClose={onClose} title={friend.name}>
      <div className="visitor-sheet">
        <img className="visitor-portrait" src={friend.sprite} alt={friend.name} loading="lazy" draggable={false} />
        {speech && <p className="visitor-speech">「{speech}」</p>}

        {greetResult && (
          <div className="visitor-gift">
            <span className="visitor-gift-row"><DustIcon size={17} /> +{greetResult.dust}</span>
            <span className="visitor-gift-row"><FragmentIcon size={16} /> +{greetResult.fragments}</span>
          </div>
        )}

        {feedResult && (
          <div className="visitor-gift">
            <img
              className="visitor-gift-envelope"
              src="assets/caizong-v1/friends/friend_gift_envelope.webp"
              alt=""
              loading="lazy"
              draggable={false}
            />
            <span className="visitor-gift-row">
              {feedResult.favorite && <HeartIcon size={14} />}
              <DustIcon size={17} /> +{feedResult.dust}
              <FragmentIcon size={16} /> +{feedResult.fragments}
              {feedResult.clover && <><CloverIcon size={16} /> +1</>}
            </span>
          </div>
        )}

        {!visitor.greeted && (
          <button
            type="button"
            className="btn primary big"
            onClick={() => {
              const r = greetVisitor();
              if (r) {
                setGreetResult(r);
                notify(`${r.friendName}留了回礼`);
              }
            }}
          >
            打招呼
          </button>
        )}

        {visitor.greeted && !visitor.fed && (
          <section className="visitor-feed">
            <div className="visitor-feed-head">
              <b>招待</b>
              {knownFavorite && <span className="visitor-favorite">★ {feedName(friend.favorite)}</span>}
            </div>
            {available.length > 0 ? (
              <div className="visitor-feed-list">
                {available.map((id) => (
                  <button
                    type="button"
                    key={id}
                    className={`visitor-feed-item ${knownFavorite && id === friend.favorite ? 'favorite' : ''}`}
                    onClick={() => {
                      const r = feedVisitor(id);
                      if (r) {
                        setFeedResult(r);
                        notify(`招待了${feedName(id)}`);
                      }
                    }}
                  >
                    <span className="visitor-feed-icon">{feedIcon(id, 22)}</span>
                    <span className="visitor-feed-name">{feedName(id)}</span>
                    <span className="visitor-feed-count">×{heldCount(id)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="empty-note">暂无食物</p>
            )}
          </section>
        )}

        <Slot name="visitor" notify={notify} />

        {visitor.fed && (
          <button
            type="button"
            className="btn primary big"
            onClick={() => {
              dismissVisitor();
              onClose();
            }}
          >
            送别
          </button>
        )}
      </div>
    </Sheet>
  );
}
