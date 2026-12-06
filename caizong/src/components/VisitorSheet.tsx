import { useEffect, useState } from 'react';
import { FRIENDS, ITEMS, MEALS, MEAL_ORDER, SEEDS, SEED_ORDER, isMealId } from '../game/data';
import { useGame, type FeedVisitorResult } from '../game/store';
import { Sheet } from './Sheet';
import { InfoTip } from './InfoTip';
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

  return (
    <Sheet open={open} onClose={onClose} title="有朋友来串门">
      <div className="visitor-sheet">
        <img className="visitor-portrait" src={friend.sprite} alt={friend.name} loading="lazy" draggable={false} />
        <div className="visitor-copy">
          <b>{friend.name}</b>
          <p>
            {feedResult
              ? feedResult.line
              : greetResult
                ? greetResult.line
                : visitor.fed
                  ? `${friend.name}吃饱了，正心满意足地准备回家。`
                  : visitor.greeted
                    ? `${friend.name}朝你眨了眨眼，已经在店里待了一会儿。`
                    : `${friend.name}正坐在店里，等你打个招呼。`}
          </p>
        </div>

        {greetResult && (
          <div className="visitor-gift">
            <span className="visitor-gift-title"><HeartIcon size={14} /> {greetResult.friendName}留下了一点心意</span>
            <span className="visitor-gift-row"><DustIcon size={18} /> +{greetResult.dust} 尘</span>
            <span className="visitor-gift-row"><FragmentIcon size={17} /> +{greetResult.fragments} 碎片</span>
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
            <span className="visitor-gift-title">
              <HeartIcon size={14} /> {feedResult.favorite ? `${feedResult.friendName}吃到了最爱的味道` : `${feedResult.friendName}吃得很开心`}
            </span>
            <span className="visitor-gift-row"><DustIcon size={18} /> +{feedResult.dust} 尘</span>
            <span className="visitor-gift-row"><FragmentIcon size={17} /> +{feedResult.fragments} 碎片</span>
            {feedResult.clover && (
              <span className="visitor-gift-row"><CloverIcon size={17} /> +1 四叶草</span>
            )}
          </div>
        )}

        {!visitor.greeted && (
          <button
            className="btn primary big"
            onClick={() => {
              const r = greetVisitor();
              if (r) {
                setGreetResult(r);
                notify(`${r.friendName}留下了礼物`);
              }
            }}
          >
            打个招呼
          </button>
        )}

        {visitor.greeted && !visitor.fed && (
          <section className="visitor-feed">
            <div className="visitor-feed-head">
              <b>请它吃点东西</b>
              <InfoTip
                text={knownFavorite
                  ? `${friend.name}爱吃${feedName(friend.favorite)}；吃到喜欢的，回礼翻倍，还可能叼来四叶草。招待后它会心满意足地离开。`
                  : '喂过才知道它喜欢什么；吃到喜欢的回礼翻倍，还可能叼来四叶草。不喜欢的会不高兴提前走。口味会记进笔记。'}
                label="招待说明"
              />
              {knownFavorite && <span className="visitor-favorite">爱吃 · {feedName(friend.favorite)}</span>}
            </div>
            {available.length > 0 ? (
              <div className="visitor-feed-list">
                {available.map((id) => (
                  <button
                    key={id}
                    className={`visitor-feed-item ${knownFavorite && id === friend.favorite ? 'favorite' : ''}`}
                    onClick={() => {
                      const r = feedVisitor(id);
                      if (r) {
                        setFeedResult(r);
                        notify(`${r.friendName}收下了${feedName(id)}`);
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
              <p className="empty-note">家里没有可以招待的东西。</p>
            )}
          </section>
        )}

        <Slot name="visitor" notify={notify} />

        {visitor.fed && (
          <button
            className="btn primary big"
            onClick={() => {
              dismissVisitor();
              onClose();
            }}
          >
            送它出门
          </button>
        )}
      </div>
    </Sheet>
  );
}