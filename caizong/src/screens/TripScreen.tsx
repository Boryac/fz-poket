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

const SLOT_LABEL = { food: '便当', umbrella: '雨伞', map: '地图', special: '护符' } as const;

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

function packEffect(id: PackItem): string {
  return isMealId(id) ? MEALS[id].effectText : ITEMS[id].desc;
}

function packSlot(id: PackItem): 'food' | 'umbrella' | 'map' | 'special' {
  return isMealId(id) ? 'food' : ITEMS[id].slot;
}

function durationLabel(ms: number): string {
  const h = ms / 3_600_000;
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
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

  useEffect(() => {
    setPacked((prev) =>
      prev.filter((id) => (isMealId(id) ? (meals[id] ?? 0) > 0 : (items[id] ?? 0) > 0)),
    );
  }, [items, meals]);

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
      <div className="screen trip-screen trip-away with-subbar">
        <div className={`travel-card ${ready ? 'ready' : ''}`}>
          <img
            className={`travel-cat ${ready ? '' : 'is-walking'}`}
            src={ready ? 'assets/caizong-v1/character/caizong_return.webp' : 'assets/caizong-v1/character/caizong_walk_side.webp'}
            alt="菜总"
            draggable={false}
          />
          <div className="travel-info">
            <h2>{tripDest?.name}</h2>
            {!ready && (
              <>
                <div className="travel-count">{formatRemaining(remaining)}</div>
                <div className="travel-track"><span style={{ width: `${progress}%` }} /></div>
                <div className="travel-chips">
                  <span className="mini-chip">{durationLabel(trip.durationMs)}</span>
                  {friend && <span className="mini-chip">{friend.name}同行</span>}
                  {sentCount > 0 && <span className="mini-chip">寄回 {sentCount} 张</span>}
                </div>
              </>
            )}
            <div className="packed-row">
              {trip.packed.map((id) => (
                <span className="packed-chip" key={id}>{packIcon(id, 15)} {packName(id)}</span>
              ))}
            </div>
          </div>
        </div>

        {latest.length > 0 && (
          <section className="travel-log" aria-label="旅途手记">
            <div className="section-title"><b>手记</b></div>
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
          </section>
        )}

        {ready && (
          <button type="button" className="btn primary big trip-claim" onClick={onClaim}>
            迎接菜总
          </button>
        )}
        <Slot name="tripAway" notify={notify} />
      </div>
    );
  }

  // ---------------- 准备出门 ----------------
  return (
    <div className="screen trip-screen with-subbar">
      <div className="trip-columns">
        <div className="trip-side">
          <section className="trip-section trip-packing">
            <div className="section-title">
              <b>行囊</b>
              <span className="trip-dots" aria-label={`今日剩余 ${dailyLeft} 次`}>
                {Array.from({ length: DAILY_TRIP_LIMIT }).map((_, idx) => (
                  <i key={idx} className={idx < dailyLeft ? 'on' : ''} />
                ))}
              </span>
            </div>
            <div className="slot-grid">
              {(['food', 'umbrella', 'map', 'special'] as const).map((slot) => {
                const packedId = packed.find((id) => packSlot(id) === slot);
                const Icon = SLOT_ICON[slot];
                const avail = slot === 'special'
                  ? (items.tea ?? 0) + (items.seal ?? 0) + (items.clover ?? 0)
                  : slot === 'food'
                    ? MEAL_ORDER.reduce((sum, id) => sum + (meals[id] ?? 0), 0) + (items.food ?? 0)
                    : (items[slot] ?? 0);
                return (
                  <button
                    type="button"
                    key={slot}
                    className={`slot ${packedId ? 'filled' : ''}`}
                    onClick={() => setPickerSlot(slot)}
                  >
                    <span className="slot-icon">
                      {packedId ? packIcon(packedId, 26) : <Icon size={24} />}
                    </span>
                    <span className="slot-name">{packedId ? packName(packedId) : SLOT_LABEL[slot]}</span>
                    {packedId ? (
                      <span className="slot-check" aria-hidden="true"><CheckIcon size={13} /></span>
                    ) : (
                      <span className="slot-count">×{avail}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <div className="trip-cta">
            {block && !block.ok && <p className="block-reason">{block.reason}</p>}
            <button
              type="button"
              className="btn primary big"
              disabled={!!block && !block.ok}
              onClick={() => {
                const result = depart(packed);
                if (result) {
                  const dest = DESTINATION_BY_ID.get(result.destinationId);
                  setPacked([]);
                  notify(`出发 → ${dest?.name ?? ''} (${durationLabel(result.durationMs)})`);
                } else {
                  notify(block && !block.ok ? block.reason : '暂不可出发');
                }
              }}
            >
              送菜总出门
            </button>
          </div>
        </div>

        <section className="trip-section trip-range">
          <div className="section-title">
            <b>范围</b>
            <span>{shop.name}</span>
          </div>
          <div className="tier-row">
            {[1, 2, 3].map((t) => {
              const unlocked = t <= shopLevel;
              const count = DESTINATIONS.filter((d) => d.tier === t).length;
              return (
                <div className={`tier-card ${unlocked ? '' : 'locked'}`} key={t}>
                  <b>{t === 1 ? '近' : t === 2 ? '中' : '远'}</b>
                  <span>{count} 处</span>
                  {!unlocked && <LockIcon size={13} />}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <Slot name="trip" notify={notify} />

      {diaries.length > 0 && (
        <section className="trip-recent">
          <div className="section-title"><b>手记</b><span>{diaries.length}</span></div>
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

      <Sheet open={pickerSlot !== null} onClose={() => setPickerSlot(null)} title={pickerSlot ? SLOT_LABEL[pickerSlot] : '装包'}>
        <div className="item-pick-list">
          {pickerItems.map((id) => {
            const held = isMealId(id) ? (meals[id] ?? 0) : (items[id] ?? 0);
            const isPacked = packed.includes(id);
            return (
              <button
                type="button"
                key={id}
                className={`item-pick ${isPacked ? 'picked' : ''}`}
                onClick={() => toggleItem(id)}
                disabled={!isPacked && held <= 0}
              >
                <span className="item-pick-icon">{packIcon(id, 24)}</span>
                <span className="item-pick-main">
                  <b>{packName(id)}</b>
                  <small>{packEffect(id)}</small>
                </span>
                <span className="item-pick-side">
                  {isPacked ? <CheckIcon size={18} /> : `×${held}`}
                </span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}
