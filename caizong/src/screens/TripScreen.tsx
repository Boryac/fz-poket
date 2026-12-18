import { useEffect, useRef, useState } from 'react';
import {
  DAILY_TRIP_LIMIT,
  DESTINATIONS,
  DESTINATION_BY_ID,
  ITEMS,
  ITEM_ORDER,
  MEALS,
  MEAL_ORDER,
  shopLevelDef,
  isMealId,
} from '../game/data';
import { canDepart, formatRemaining, localDateKey, revealedSteps, tripRemainingMs } from '../game/logic';
import { useGame } from '../game/store';
import { useNow } from '../hooks/useNow';
import { slots, packInto, slotOf } from '../game/tripBoard';
import { TripMap } from './TripMap';
import '../styles/tripBoard.css';
import { Slot } from '../components/Slot';
import { packIcon } from '../components/packIcon';
import { FoodIcon, MapIcon, TeacupIcon, UmbrellaIcon } from '../components/Icons';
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

function packName(id: PackItem): string {
  return isMealId(id) ? MEALS[id].name : ITEMS[id].name;
}

function packEffect(id: PackItem): string {
  return isMealId(id) ? MEALS[id].effectText : ITEMS[id].desc;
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
  useEffect(() => {
    if (trip) return;
    setPacked((p) => {
      const ok = p.filter((id) => (isMealId(id) ? meals[id] > 0 : items[id] > 0));
      if (ok.length) return ok;
      const meal = MEAL_ORDER.find((id) => meals[id] > 0);
      return items.food > 0 ? ['food'] : meal ? [meal] : [];
    });
  }, [items, meals, trip]);
  const [hint, setHint] = useState('点选或拖入行囊，长按查看用途');
  const [leaving, setLeaving] = useState(false);
  const drag = useRef<{ x: number; y: number; pointer: number; timer: number; held: boolean; moving: boolean } | null>(
    null,
  );
  const suppress = useRef(false);
  useEffect(() => () => window.clearTimeout(drag.current?.timer), []);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(false), 1600);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const dailyLeft = DAILY_TRIP_LIMIT - (daily.date === localDateKey(now) ? daily.trips : 0);
  const block = canDepart({ trip, daily }, packed, now);

  if (trip) {
    const ready = remaining <= 0;
    const progress = Math.min(1, Math.max(0, 1 - remaining / (trip.durationMs / Math.max(1, timeScale))));
    const seen = trip.journey ? revealedSteps(trip.journey, now) : [];
    const dest = DESTINATION_BY_ID.get(trip.destinationId);
    const sent = mailbox.filter((m) => m.tripId === trip.id).length;
    const known = ready || sent > 0 || seen.some((s) => s.kind === 'sight') || progress >= 0.66;
    const showTrip = known && trip.journey?.reached !== false;
    return (
      <div className="screen trip-screen with-subbar cz-trip">
        <div className="cz-trip-lead">
          <b>{showTrip ? (dest?.hidden ? '奇遇 · ' : '') + dest?.name : ready ? '散步归来' : '在福州漫游'}</b>
          {ready ? (
            <button className="btn primary trip-claim" onClick={onClaim}>
              迎接菜总
            </button>
          ) : (
            <span>距回家 {formatRemaining(remaining)}</span>
          )}
        </div>
        <TripMap region={showTrip ? (dest?.regionId ?? dest?.id) : undefined} progress={progress} />
        <div className="cz-travel-notes">
          <Slot name="tripAway" notify={notify} />
          {sent > 0 && (
            <span>
              <img src="assets/caizong-v1/ui/small_envelope.webp" alt="信件" />
              已寄回 {sent} 张
            </span>
          )}
          {trip.packed.map((id) => (
            <span key={id}>
              {packIcon(id)} {packName(id)}
            </span>
          ))}
        </div>
        <div className="cz-log">
          {seen
            .slice()
            .reverse()
            .map((s, i) => (
              <p key={s.at + '-' + i}>
                <b>{s.title}</b>　{s.text}
              </p>
            ))}
        </div>
        {leaving && (
          <button className="cz-depart" onClick={() => setLeaving(false)} aria-label="跳过出门动画">
            <span className="cz-leaving-room">
              <i aria-hidden="true" />
            </span>
            <span>出门啦！</span>
          </button>
        )}
      </div>
    );
  }
  function finish(e: React.PointerEvent<HTMLButtonElement>, id: PackItem, abort = false) {
    const g = drag.current;
    if (!g || g.pointer !== e.pointerId) return;
    clearTimeout(g.timer);
    drag.current = null;
    const btn = e.currentTarget;
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-cz-slot]')
      ?.dataset.czSlot;
    btn.style.removeProperty('transform');
    btn.classList.remove('lifting');
    if (!abort && g.moving) {
      if (target === slotOf(id)) {
        setPacked((p) => packInto(p, id, target));
        setHint(packName(id) + ' 已装好');
      } else setHint('请放在「' + slots[slotOf(id)] + '」格');
    }
  }
  return (
    <div className="screen trip-screen with-subbar cz-trip">
      <div className="cz-trip-lead">
        <b>出门前的准备</b>
        <small>今日还可出门 {Math.max(0, dailyLeft)} 次</small>
      </div>
      <div className="cz-table">
        <div className="cz-stock" aria-label="道具收纳架">
          {[...ITEM_ORDER, ...MEAL_ORDER].map((id) => {
            const count = isMealId(id) ? meals[id] : items[id];
            const desc = packName(id) + ' · ' + packEffect(id);
            const chosen = packed.includes(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={chosen}
                disabled={!count}
                aria-label={packName(id) + ' ×' + (count || 0)}
                onFocus={() => setHint(desc)}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse' && !drag.current) setHint(desc);
                }}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  if (!e.isPrimary || e.button !== 0 || drag.current) return;
                  suppress.current = false;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                    x: e.clientX,
                    y: e.clientY,
                    pointer: e.pointerId,
                    held: false,
                    moving: false,
                    timer: window.setTimeout(() => {
                      if (!drag.current) return;
                      drag.current.held = true;
                      suppress.current = true;
                      setHint(desc);
                    }, 420),
                  };
                }}
                onPointerMove={(e) => {
                  const g = drag.current;
                  if (!g || g.pointer !== e.pointerId || g.held) return;
                  const dx = e.clientX - g.x,
                    dy = e.clientY - g.y;
                  if (Math.hypot(dx, dy) < 6 && !g.moving) return;
                  clearTimeout(g.timer);
                  g.moving = true;
                  suppress.current = true;
                  e.currentTarget.classList.add('lifting');
                  e.currentTarget.style.transform = `translate(${dx}px,${dy}px) rotate(-6deg) scale(1.1)`;
                }}
                onPointerUp={(e) => finish(e, id)}
                onPointerCancel={(e) => finish(e, id, true)}
                onLostPointerCapture={(e) => finish(e, id, true)}
                onClick={(e) => {
                  if (e.detail && suppress.current) return;
                  setPacked((p) => (chosen ? p.filter((v) => v !== id) : packInto(p, id, slotOf(id))));
                  setHint(desc);
                }}
              >
                {packIcon(id, 31)}
                <span>{packName(id)}</span>
                <small>{count || 0}</small>
              </button>
            );
          })}
        </div>
        <div className="cz-bag">
          {Object.entries(slots).map(([key, label]) => {
            const id = packed.find((x) => slotOf(x) === key);
            const Icon = SLOT_ICON[key as keyof typeof slots];
            return (
              <button
                key={key}
                data-cz-slot={key}
                aria-label={id ? '取出' + packName(id) : label}
                onClick={() => {
                  if (id) setPacked((p) => p.filter((x) => x !== id));
                  else setHint('从收纳架选取' + label);
                }}
              >
                {id ? (
                  <strong key={id}>
                    {packIcon(id, 36)}
                    {packName(id)}
                  </strong>
                ) : (
                  <>
                    <Icon size={30} />
                    {label}
                  </>
                )}
              </button>
            );
          })}
        </div>
        <img src="assets/caizong-v1/character/caizong_front.webp" alt="菜总在收拾行囊" draggable={false} />
      </div>
      <div className="cz-pack-controls">
        <span role="status">{block.ok ? hint : block.reason}</span>
        <button
          type="button"
          className="btn primary big"
          disabled={!block.ok}
          onClick={() => {
            if (depart(packed)) {
              setPacked([]);
              setLeaving(!matchMedia('(prefers-reduced-motion: reduce)').matches);
            } else notify('暂不可出发');
          }}
        >
          送菜总出门
        </button>
      </div>
      <div className="cz-travel-notes">
        <span>
          {shopLevelDef(shopLevel).name} · 可达 {DESTINATIONS.filter((d) => d.tier <= shopLevel).length} 处
        </span>
        <Slot name="trip" notify={notify} />
      </div>
      {diaries.length > 0 && (
        <details className="cz-log">
          <summary>旅行手记 · {diaries.length}</summary>
          {diaries.slice(0, 3).map((d) => (
            <p key={d.id}>
              <b>{d.regionName}</b>　{d.text}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
