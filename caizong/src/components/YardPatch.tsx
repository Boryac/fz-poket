import { useRef, useState, type PointerEvent } from 'react';
import { seasonOf, weatherOf } from '../game/calendar';
import { SEEDS } from '../game/data';
import { formatRemaining, plotReadyAt } from '../game/logic';
import { collectMods } from '../game/modifiers';
import { useGame } from '../game/store';
import type { SeedId } from '../game/types';
import { useNow } from '../hooks/useNow';
import '../styles/yardPatch.css';

function Crop({ seed }: { seed: SeedId }) {
  return (
    <svg viewBox="0 0 64 58" aria-hidden="true" stroke="#544126" strokeWidth="1.6" strokeLinejoin="round">
      <ellipse cx="31" cy="49" rx="23" ry="5" stroke="none" fill="#55342155" />
      {seed === 'pumpkin' ? (
        <>
          <path d="M30 23Q23 11 37 7L40 12Q31 14 35 23Z" fill="#758745" />
          <path d="M34 16Q44 4 53 14Q47 24 34 16Z" fill="#93ac55" />
          <path d="M32 21C-2 8 0 60 32 49C62 58 65 10 32 21Z" fill="#e6993e" />
          <ellipse cx="32" cy="35" rx="14" ry="16" fill="#f8b455" />
          <ellipse cx="32" cy="35" rx="6" ry="16" fill="#ffd07c" />
        </>
      ) : (
        <>
          {seed === 'radish' && <path d="M33 21C12 19 21 43 34 51Q30 47 37 42C50 33 48 20 33 21Z" fill="#fffae1" />}
          <g transform={seed === 'radish' ? 'translate(7 1) scale(.78 .55)' : undefined}>
            <path d="M32 48Q8 15 29 6Q50 1 32 48Z" fill="#a7b94b" />
            <path d="M33 48C31 8 0 9 9 29Q13 42 33 48Z" fill="#6c993c" />
            <path d="M30 48C32 13 59 4 56 24Q54 41 30 48Z" fill="#87aa41" />
            <path d="M32 48L31 15M32 48L16 26M32 48L48 22" stroke="#e3e293" fill="none" />
          </g>
        </>
      )}
    </svg>
  );
}

interface Swipe {
  id: number;
  start: number;
  last: number;
  crops: number;
  fragments: number;
  clovers: number;
}

export function YardPatch({ onGarden, notify }: { onGarden: () => void; notify: (s: string) => void }) {
  const now = useNow();
  const plots = useGame((s) => s.garden.plots);
  const scale = useGame((s) => s.timeScale);
  const grow = collectMods(useGame.getState(), { now, season: seasonOf(now), weather: weatherOf(now) }).garden
    .growFactor;
  const swipe = useRef<Swipe | null>(null);
  const [picked, setPicked] = useState<Record<number, SeedId>>({});

  function visit(index: number, gesture: Swipe) {
    const state = useGame.getState();
    const plot = state.garden.plots[index];
    if (!plot) return;
    const reward = state.harvestPlot(index);
    if (!reward) return;
    gesture.crops += reward.crop;
    gesture.fragments += reward.fragments;
    if (reward.clover) gesture.clovers++;
    setPicked((old) => ({ ...old, [index]: plot.seedId }));
  }

  function finish(gesture: Swipe) {
    if (gesture.crops) {
      notify(
        '食材 +' +
          gesture.crops +
          ' · 碎片 +' +
          gesture.fragments +
          (gesture.clovers ? ' · 四叶草 +' + gesture.clovers : ''),
      );
    }
  }

  function select(index: number) {
    const tap = { id: 0, start: index, last: index, crops: 0, fragments: 0, clovers: 0 };
    visit(index, tap);
    if (tap.crops) finish(tap);
    else onGarden();
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const gesture = swipe.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientY < rect.top || event.clientY > rect.bottom) return;
    const hit = Math.max(
      0,
      Math.min(plots.length - 1, Math.floor(((event.clientX - rect.left) / rect.width) * plots.length)),
    );
    if (hit === gesture.last) return;
    // Include intermediate beds even when a fast swipe skips a pointer event.
    for (let i = Math.min(gesture.last, hit); i <= Math.max(gesture.last, hit); i++) visit(i, gesture);
    gesture.last = hit;
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    const gesture = swipe.current;
    if (!gesture || event.pointerId !== gesture.id) return;
    swipe.current = null;
    if (gesture.crops) finish(gesture);
    else if (event.type === 'pointerup' && gesture.start === gesture.last) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom &&
        event.clientX >= rect.left &&
        event.clientX <= rect.right
      )
        select(gesture.start);
    }
  }

  return (
    <div
      className="yard-patch"
      role="group"
      aria-label="菜地，轻点或划过收获"
      onPointerMove={move}
      onPointerUp={(event) => {
        move(event);
        end(event);
      }}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      {plots.map((plot, i) => {
        const remaining = plot ? plotReadyAt(plot, scale, grow) - now : 0;
        const ready = plot && remaining <= 0;
        const label = !plot
          ? '前往菜园播种'
          : ready
            ? '收获' + SEEDS[plot.seedId].name
            : SEEDS[plot.seedId].name + '还有' + formatRemaining(remaining);
        return (
          <button
            type="button"
            key={i}
            aria-label={label}
            title={label}
            onPointerDown={(event) => {
              if (event.button !== 0 || !event.isPrimary || swipe.current) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              swipe.current = { id: event.pointerId, start: i, last: i, crops: 0, fragments: 0, clovers: 0 };
            }}
            onClick={(event) => {
              if (event.detail === 0) select(i);
            }}
          >
            {plot ? (
              <span className={ready ? 'ripe' : 'sprouting'}>
                <Crop seed={ready ? plot.seedId : 'greens'} />
              </span>
            ) : (
              <span className="yard-sow" aria-hidden="true">
                +
              </span>
            )}
            {picked[i] && (
              <span
                className="yard-picked"
                onAnimationEnd={() =>
                  setPicked((old) => {
                    const next = { ...old };
                    delete next[i];
                    return next;
                  })
                }
              >
                <Crop seed={picked[i]} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
