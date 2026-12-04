import { useEffect, useMemo, useState } from 'react';
import { DAILY_TRIP_LIMIT, DESTINATIONS, DESTINATION_BY_ID, FRIENDS, ITEMS, ITEM_ORDER, MEALS, MEAL_ORDER, shopLevelDef, isMealId } from '../game/data';
import {
  canDepart,
  formatRemaining,
  localDateKey,
  revealedSteps,
  tripRemainingMs,
} from '../game/logic';
import { useGame } from '../game/store';
import { useNow } from '../hooks/useNow';
import { Sheet } from '../components/Sheet';
import { Slot } from '../components/Slot';
import {
  CheckIcon,
  CloverIcon,
  FoodIcon,
  LockIcon,
  MapIcon,
  SealIcon,
  TeacupIcon,
  UmbrellaIcon,
} from '../components/Icons';
import type { PackItem } from '../game/types';

interface Props {
  onClaim: () => void;
  notify: (msg: string) => void;
}

const SLOT_ICON = {
  food: FoodIcon,
  umbrella: UmbrellaIcon,
  map: MapIcon,
  special: TeacupIcon,
};

const SLOT_LABEL = { food: '干粮', umbrella: '雨伞', map: '地图', special: '随身物' } as const;

function packIcon(id: PackItem, size = 18) {
  if (isMealId(id)) return <FoodIcon size={size} />;
  if (id === 'clover') return <CloverIcon size={size} />;
  if (id === 'tea') return <TeacupIcon size={size} />;
  if (id === 'seal') return <SealIcon size={size} />;
  if (id === 'food') return <FoodIcon size={size} />;
  return id === 'umbrella' ? <UmbrellaIcon size={size} /> : <MapIcon size={size} />;
}

function packName(id: PackItem): string {
  return isMealId(id) ? MEALS[id].name : ITEMS[id].name;
}

function packDesc(id: PackItem): string {
  return isMealId(id) ? `${MEALS[id].desc}（${MEALS[id].effectText}）` : ITEMS[id].desc;
}

function packSlot(id: PackItem): 'food' | 'umbrella' | 'map' | 'special' {
  return isMealId(id) ? 'food' : ITEMS[id].slot;
}

function durationLabel(ms: number): string {
  const h = ms / 3_600_000;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} 小时`;
}

export function TripScreen({ onClaim, notify }: Props) {
  const now = useNow();
  const shopLevel = useGame((s) => s.shopLevel);
  const trip = useGame((s) => s.trip);
  const items = useGame((s) => s.items);
  const meals = useGame((s) => s.meals);
  const diaries = useGame((s) => s.diaries);
  const mailbox = useGame((s) => s.mailbox);
  const daily = useGame((s) => s.daily);
  const timeScale = useGame((s) => s.timeScale);
  const depart = useGame((s) => s.depart);

  const [packed, setPacked] = useState<PackItem[]>(() => {
    if (items.food > 0) return ['food'];
    const firstMeal = MEAL_ORDER.find((id) => (meals[id] ?? 0) > 0);
    return firstMeal ? [firstMeal] : [];
  });
  const [pickerSlot, setPickerSlot] = useState<'food' | 'umbrella' | 'map' | 'special' | null>(null);

  // 道具/便当被消耗后，清掉已不存在的装包项，避免“已装上”与实际库存不符
  useEffect(() => {
    setPacked((prev) =>
      prev.filter((id) => (isMealId(id) ? (meals[id] ?? 0) > 0 : (items[id] ?? 0) > 0)),
    );
  }, [items, meals]);

  // 归来后如果装包被清空，自动把现有的第一份吃的放回包里
  useEffect(() => {
    if (trip) return;
    setPacked((prev) => {
      if (prev.length > 0) return prev;
      if (items.food > 0) return ['food'];
      const firstMeal = MEAL_ORDER.find((id) => (meals[id] ?? 0) > 0);
      return firstMeal ? [firstMeal] : prev;
    });
  }, [trip, items, meals]);

  const shop = shopLevelDef(shopLevel);
  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const ready = !!trip && remaining <= 0;
  const tripDest = trip ? DESTINATION_BY_ID.get(trip.destinationId) : null;
  const todayTrips = daily.date === localDateKey(now) ? daily.trips : 0;
  const dailyLeft = Math.max(0, DAILY_TRIP_LIMIT - todayTrips);

  const block = useMemo(
    () => (trip ? null : canDepart({ trip, daily }, packed, now)),
    [trip, daily, packed, now],
  );

  const toggleItem = (itemId: PackItem) => {
    const slot = packSlot(itemId);
    const held = isMealId(itemId) ? (meals[itemId] ?? 0) : (items[itemId] ?? 0);
    if (!packed.includes(itemId) && held <= 0) return;
    setPacked((prev) => {
      const without = prev.filter((x) => packSlot(x) !== slot);
      if (prev.includes(itemId)) return without;
      return [...without, itemId];
    });
    setPickerSlot(null);
  };

  const pickerItems: PackItem[] =
    pickerSlot === 'food'
      ? [...MEAL_ORDER, 'food']
      : ITEM_ORDER.filter((id) => ITEMS[id].slot === pickerSlot);

  // ---------------- 出门中 ----------------
  if (trip) {
    const progress = Math.min(100, Math.max(0, 100 - (remaining / (trip.durationMs / Math.max(1, timeScale))) * 100));
    const seen = trip.journey ? revealedSteps(trip.journey, now) : [];
    const latest = [...seen].reverse().slice(0, 2);
    const friend = trip.journey?.companionId ? FRIENDS[trip.journey.companionId] : null;
    const sentCount = mailbox.filter((letter) => letter.tripId === trip.id).length;
    return (
      <div className="screen trip-screen trip-away with-topbar">
        <header className="screen-head">
          <h1>出行</h1>
        </header>

        <div className={`travel-card ${ready ? 'ready' : ''}`}>
          <span className="travel-kicker">{ready ? '门口传来脚步声' : '菜总正在路上'}</span>
          <h2>{tripDest?.name}</h2>
          {ready ? null : (
            <>
              <div className="travel-count">{formatRemaining(remaining)}</div>
              <div className="travel-track"><span style={{ width: `${progress}%` }} /></div>
              <p className="travel-meta">
                {durationLabel(trip.durationMs)}
                {friend ? ` · ${friend.name}同行` : ''}
              </p>
            </>
          )}
          <div className="packed-row">
            {trip.packed.map((id) => (
              <span className="packed-chip" key={id}>{packIcon(id)} {packName(id)}</span>
            ))}
          </div>
          <img className="travel-cat" src="assets/characters/caizong-side.webp" alt="" draggable={false} />
        </div>

        <section className="travel-log" aria-label="旅途手记">
          <div className="section-title">
            <b>旅途手记</b>
            <span>{ready ? '已回到门口' : sentCount > 0 ? `已寄回 ${sentCount} 张` : '边走边记'}</span>
          </div>
          {latest.length === 0 ? (
            <p className="travel-log-empty">菜总刚出门，还没走远。</p>
          ) : (
            <ol className="travel-log-list">
              {latest.map((step, i) => (
                <li className={`travel-log-item kind-${step.kind}`} key={`${step.at}-${i}`}>
                  <span className="log-dot" />
                  <div>
                    <b>{step.title}</b>
                    <p>{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {trip.journey && !trip.journey.reached && ready ? (
            <p className="travel-log-note">这趟走累了，在半路折返。没到目的地，但路上也捡到了一些东西。</p>
          ) : null}
          {sentCount > 0 && !ready ? (
            <p className="travel-log-note">寄回的明信片已经放进店里的信箱。</p>
          ) : null}
        </section>

        {ready ? (
          <button className="btn primary big trip-claim" onClick={onClaim}>菜总回来啦 · 看看带了什么</button>
        ) : null}
        <Slot name="tripAway" notify={notify} />
      </div>
    );
  }

  // ---------------- 准备出门 ----------------
  return (
    <div className="screen trip-screen with-topbar">
      <header className="screen-head">
        <h1>出行</h1>
      </header>

      <div className="trip-columns">
        <section className="trip-section trip-range">
          <div className="section-title">
            <b>散步范围</b>
            <span>{shop.name} · 今日剩 {dailyLeft} 次</span>
          </div>
          <div className="tier-row">
            {[1, 2, 3].map((t) => {
              const unlocked = t <= shopLevel;
              const count = DESTINATIONS.filter((d) => d.tier === t).length;
              return (
                <div className={`tier-card ${unlocked ? '' : 'locked'}`} key={t}>
                  <b>{t === 1 ? '近处' : t === 2 ? '中程' : '远端'}</b>
                  <span>{count} 个去处</span>
                  {!unlocked && <LockIcon size={14} />}
                </div>
              );
            })}
          </div>
          <p className="range-note">
            目的地和时长由菜总决定
          </p>
        </section>

        <div className="trip-side">
          <section className="trip-section trip-packing">
            <div className="section-title">
              <b>装包</b>
            </div>
            <div className="slot-grid">
              {(['food', 'umbrella', 'map', 'special'] as const).map((slot) => {
                const packedId = packed.find((id) => packSlot(id) === slot);
                const Icon = SLOT_ICON[slot];
                return (
                  <button key={slot} className={`slot ${packedId ? 'filled' : ''}`} onClick={() => setPickerSlot(slot)}>
                    <span className="slot-icon">
                      {packedId ? packIcon(packedId, 24) : <Icon size={24} />}
                    </span>
                    <span className="slot-name">{packedId ? packName(packedId) : SLOT_LABEL[slot]}</span>
                    <span className="slot-count">
                      {packedId
                        ? '已装上'
                        : slot === 'special'
                          ? `持有 ${(items.tea ?? 0) + (items.seal ?? 0) + (items.clover ?? 0)}`
                          : slot === 'food'
                            ? `便当 ${MEAL_ORDER.reduce((sum, id) => sum + (meals[id] ?? 0), 0)} · 干粮 ${items.food ?? 0}`
                            : `持有 ${items[slot] ?? 0}`}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="trip-cta">
            {block && !block.ok && <p className="block-reason">{block.reason}</p>}
            <button
              className="btn primary big"
              disabled={!!block && !block.ok}
              onClick={() => {
                const result = depart(packed);
                if (result) {
                  const dest = DESTINATION_BY_ID.get(result.destinationId);
                  setPacked([]);
                  notify(`菜总往${dest?.name ?? ''}去了 · ${durationLabel(result.durationMs)}`);
                } else {
                  notify(block && !block.ok ? block.reason : '现在还不能出门');
                }
              }}
            >
              送菜总出门
            </button>
          </div>
        </div>
      </div>

      <Slot name="trip" notify={notify} />

      {diaries.length > 0 && (
        <section className="trip-recent">
          <div className="section-title">
            <b>最近的手记</b>
            <span>共 {diaries.length} 篇</span>
          </div>
          <div className="recent-diaries">
            {diaries.slice(0, 3).map((diary) => (
              <article className="recent-diary" key={diary.id}>
                <b>{diary.regionName}</b>
                <p>{diary.text}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <Sheet open={pickerSlot !== null} onClose={() => setPickerSlot(null)} title={pickerSlot ? `装${SLOT_LABEL[pickerSlot]}` : '装包'}>
        <div className="item-pick-list">
          {pickerItems.map((id) => {
            const held = isMealId(id) ? (meals[id] ?? 0) : (items[id] ?? 0);
            const isPacked = packed.includes(id);
            return (
              <button key={id} className={`item-pick ${isPacked ? 'picked' : ''}`} onClick={() => toggleItem(id)} disabled={!isPacked && held <= 0}>
                <span className="item-pick-icon">{packIcon(id, 26)}</span>
                <span className="item-pick-main">
                  <b>{packName(id)}</b>
                  <small>{packDesc(id)}</small>
                </span>
                <span className="item-pick-side">
                  {isPacked ? <CheckIcon size={18} /> : `持有 ${held}`}
                </span>
              </button>
            );
          })}
          {pickerItems.length === 0 && <p className="empty-note">这里没有可装的东西</p>}
        </div>
      </Sheet>
    </div>
  );
}
