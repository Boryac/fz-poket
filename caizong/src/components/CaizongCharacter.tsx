import { useCharacterMotion } from './useCharacterMotion';
import { memo, useEffect, useRef } from 'react';
import { pickNextSpot, RETURN_SPOT, SPOT_BY_ID, timeTintOf, YARD_STROLL_WAYPOINTS } from '../game/caizongBehavior';
import { tripRemainingMs } from '../game/logic';
import { useGame } from '../game/store';
import { useScene, type CharacterAction, type EmoteKind } from '../game/sceneState';
import { weatherOf } from '../game/calendar';
import { useNow } from '../hooks/useNow';
import '../styles/scene.css';
import '../styles/characterMotion.css';

function EmoteBubble({ kind }: { kind: EmoteKind }) {
  if (kind === 'zzz') {
    return (
      <span className="cz-emote cz-emote-zzz" aria-hidden="true">
        <i>z</i>
        <i>Z</i>
        <i>Z</i>
      </span>
    );
  }
  if (kind === 'steam') {
    return (
      <span className="cz-emote cz-emote-steam" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    );
  }
  const symbol = kind === 'heart' ? '♥' : kind === 'music' ? '♪' : '✦';
  return (
    <span className={`cz-emote cz-emote-pop is-${kind}`} aria-hidden="true">
      {symbol}
    </span>
  );
}

interface Props {
  orientation: 'portrait' | 'landscape';
  onPoke?: () => void;
  onClaimReturn?: () => void;
}

export const CaizongCharacter = memo(function CaizongCharacter({ orientation, onPoke, onClaimReturn }: Props) {
  const now = useNow();
  const trip = useGame((s) => s.trip);
  const timeScale = useGame((s) => s.timeScale);

  const scene = useScene((s) => s.scene);
  const action = useScene((s) => s.action);
  const spotId = useScene((s) => s.spotId);
  const customPos = useScene((s) => s.customPos);
  const emote = useScene((s) => s.emote);
  const applySpot = useScene((s) => s.applySpot);
  const startStroll = useScene((s) => s.startStroll);
  const triggerPoke = useScene((s) => s.triggerPoke);

  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const isAway = !!trip && remaining > 0;
  const isReadyReturn = !!trip && remaining <= 0;

  const spot = spotId ? SPOT_BY_ID.get(spotId) : null;
  const effectiveAction: CharacterAction = isReadyReturn ? 'return' : action;

  const retSpot = RETURN_SPOT[scene];
  // 散步点在横竖构图中按相同顺序配对，转屏时沿用同一个地点。
  const opposite = orientation === 'portrait' ? 'landscape' : 'portrait';
  const waypoint = customPos && YARD_STROLL_WAYPOINTS[orientation][YARD_STROLL_WAYPOINTS[opposite].indexOf(customPos)];
  const pos = isReadyReturn
    ? retSpot[orientation]
    : (waypoint ?? customPos ?? spot?.[orientation] ?? { x: 0.48, y: 0.78 });
  const widthPct = isReadyReturn
    ? orientation === 'portrait'
      ? retSpot.portraitWidth
      : retSpot.landscapeWidth
    : customPos
      ? orientation === 'portrait'
        ? 21
        : 15.5
      : orientation === 'portrait'
        ? (spot?.portraitWidth ?? 21)
        : (spot?.landscapeWidth ?? 15.5);

  const hideShadow = !isReadyReturn && (spot?.hideShadow ?? false);
  const tint = weatherOf(now) === 'rain' ? 'rain' : timeTintOf(now);
  const showEmote: EmoteKind | null = isReadyReturn ? 'sparkle' : emote;

  const { canvas, active, moving, fallback } = useCharacterMotion({
    space: scene + orientation + (isAway ? '-away' : ''),
    x: pos.x,
    y: pos.y,
    width: widthPct / 100,
    action: effectiveAction,
    shadow: !hideShadow,
  });

  const orientationRef = useRef(orientation);
  orientationRef.current = orientation;

  // 自主生活调度：在家时每 18–30s 自然切换起居动作，或在庭院小路上慢走一段。
  useEffect(() => {
    if (!active || isAway || isReadyReturn) return;
    let timer: number | null = null;
    const schedule = () => {
      const delay = 18_000 + Math.floor(Math.random() * 12_000);
      timer = window.setTimeout(() => {
        const cur = useScene.getState();
        if (cur.scene !== scene) return;
        const orient = orientationRef.current;
        // 庭院有 40% 概率沿屋前小路散步换位，增加活灵活现感
        if (scene === 'yard' && Math.random() < 0.42) {
          const waypoints = YARD_STROLL_WAYPOINTS[orient];
          const curSpot = cur.spotId ? SPOT_BY_ID.get(cur.spotId) : null;
          const fromX = cur.customPos?.x ?? curSpot?.[orient].x ?? 0.5;
          const far = waypoints.filter((p) => Math.abs(p.x - fromX) > 0.14);
          const target = (far.length ? far : waypoints)[Math.floor(Math.random() * (far.length || waypoints.length))];
          startStroll(target, fromX, 4200);
        } else {
          const next = pickNextSpot(scene, new Date().getHours(), cur.spotId);
          applySpot(next);
        }
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [active, scene, isAway, isReadyReturn, applySpot, startStroll]);

  if (isAway) return null;

  const handleClick = () => {
    if (isReadyReturn) {
      onClaimReturn?.();
      return;
    }
    triggerPoke();
    onPoke?.();
  };

  return (
    <button
      type="button"
      className={['caizong-char cz-actor', `scene-${scene}`, `action-${effectiveAction}`, `tint-${tint}`]
        .filter(Boolean)
        .join(' ')}
      style={fallback ? { left: pos.x * 100 + '%', top: pos.y * 100 + '%', width: widthPct + '%' } : undefined}
      onClick={(event) => {
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          const rect = event.currentTarget.getBoundingClientRect();
          const tilt = event.detail && event.clientX < rect.left + rect.width / 2 ? -5 : 5;
          canvas.current?.getAnimations().forEach((animation) => animation.cancel());
          canvas.current?.animate(
            [{ rotate: '0deg' }, { rotate: tilt + 'deg' }, { rotate: -tilt / 2 + 'deg' }, { rotate: '0deg' }],
            { duration: 370, easing: 'ease-out' },
          );
        }
        handleClick();
      }}
      aria-label={isReadyReturn ? '菜总回来啦，点击迎接' : '逗一逗菜总'}
    >
      {fallback ? (
        <img className="caizong-sprite" src="assets/caizong-v1/character/caizong_front.webp" alt="" />
      ) : (
        <canvas ref={canvas} className="caizong-sprite" width="320" height="336" aria-hidden="true" />
      )}
      {!moving && showEmote && <EmoteBubble kind={showEmote} />}
    </button>
  );
});

export type { CharacterAction, EmoteKind } from '../game/sceneState';
