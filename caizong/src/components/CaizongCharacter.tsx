// 菜总角色：2D 重绘手绘版，深度融入庭院/小屋场景。
// - 出门中不渲染在家，归来待领时在门口挥手；
// - 根据当前行为点位精确锚定与透视缩放，并随真实时段/天气同步环境色温；
// - 自主起居调度（看书/写信/吃饭/睡觉/等锅/照镜/洗脸/寻草/浇花/池边/小路散步）+ 点击 Q 弹与视觉符号。
import { memo, useEffect, useRef } from 'react';
import {
  pickNextSpot,
  RETURN_SPOT,
  SPOT_BY_ID,
  timeTintOf,
  YARD_STROLL_WAYPOINTS,
} from '../game/caizongBehavior';
import { tripRemainingMs } from '../game/logic';
import { useGame } from '../game/store';
import { useScene, type CharacterAction, type EmoteKind } from '../game/sceneState';
import { weatherOf } from '../game/calendar';
import { useNow } from '../hooks/useNow';
import '../styles/scene.css';

const SRC: Record<Exclude<CharacterAction, 'idle'>, string> = {
  eat: 'assets/caizong-v1/character/caizong_eat.webp',
  read: 'assets/caizong-v1/character/caizong_read.webp',
  write: 'assets/caizong-v1/character/caizong_write.webp',
  wash: 'assets/caizong-v1/character/caizong_wash.webp',
  water_plant: 'assets/caizong-v1/character/caizong_water_plant.webp',
  groom: 'assets/caizong-v1/character/caizong_groom.webp',
  collect_clover: 'assets/caizong-v1/character/caizong_collect_clover.webp',
  pack: 'assets/caizong-v1/character/caizong_pack.webp',
  pond: 'assets/caizong-v1/character/caizong_pond.webp',
  sleep: 'assets/caizong-v1/character/caizong_sleep.webp',
  wait_stove: 'assets/caizong-v1/character/caizong_wait_stove.webp',
  walk_front: 'assets/caizong-v1/character/caizong_walk_front.webp',
  walk_side: 'assets/caizong-v1/character/caizong_walk_side.webp',
  walk_out: 'assets/caizong-v1/character/caizong_walk_out.webp',
  return: 'assets/caizong-v1/character/caizong_return.webp',
};

const IDLE_SRC = 'assets/caizong-v1/character/caizong_front.webp';
const SHADOW_SRC = 'assets/caizong-v1/character/caizong_shadow.webp';

function EmoteBubble({ kind }: { kind: EmoteKind }) {
  if (kind === 'zzz') {
    return (
      <span className="cz-emote cz-emote-zzz" aria-hidden="true">
        <i>z</i><i>Z</i><i>Z</i>
      </span>
    );
  }
  if (kind === 'steam') {
    return (
      <span className="cz-emote cz-emote-steam" aria-hidden="true">
        <i /><i /><i />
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

export const CaizongCharacter = memo(function CaizongCharacter({
  orientation,
  onPoke,
  onClaimReturn,
}: Props) {
  const now = useNow();
  const trip = useGame((s) => s.trip);
  const timeScale = useGame((s) => s.timeScale);

  const scene = useScene((s) => s.scene);
  const action = useScene((s) => s.action);
  const spotId = useScene((s) => s.spotId);
  const customPos = useScene((s) => s.customPos);
  const facing = useScene((s) => s.facing);
  const emote = useScene((s) => s.emote);
  const pokeSeq = useScene((s) => s.pokeSeq);
  const applySpot = useScene((s) => s.applySpot);
  const startStroll = useScene((s) => s.startStroll);
  const triggerPoke = useScene((s) => s.triggerPoke);

  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const isAway = !!trip && remaining > 0;
  const isReadyReturn = !!trip && remaining <= 0;

  const orientationRef = useRef(orientation);
  orientationRef.current = orientation;

  // 自主生活调度：在家时每 18–30s 自然切换起居动作，或在庭院小路上慢走一段。
  useEffect(() => {
    if (isAway || isReadyReturn) return;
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
  }, [scene, isAway, isReadyReturn, applySpot, startStroll]);

  // 外出中不留在家里，彻底消除“不在家却站着”的穿帮
  if (isAway) return null;

  const spot = spotId ? SPOT_BY_ID.get(spotId) : null;
  const effectiveAction: CharacterAction = isReadyReturn ? 'return' : action;
  const src = effectiveAction === 'idle' ? IDLE_SRC : SRC[effectiveAction];
  const smallCanvas = effectiveAction === 'return' || effectiveAction === 'walk_out';

  const retSpot = RETURN_SPOT[scene];
  const pos = isReadyReturn
    ? retSpot[orientation]
    : customPos ?? spot?.[orientation] ?? { x: 0.48, y: 0.78 };
  const widthPct = isReadyReturn
    ? (orientation === 'portrait' ? retSpot.portraitWidth : retSpot.landscapeWidth)
    : customPos
      ? (orientation === 'portrait' ? 21 : 15.5)
      : (orientation === 'portrait' ? (spot?.portraitWidth ?? 21) : (spot?.landscapeWidth ?? 15.5));

  const hideShadow = !isReadyReturn && (spot?.hideShadow ?? false);
  const tint = weatherOf(now) === 'rain' ? 'rain' : timeTintOf(now);
  const isWalking = effectiveAction === 'walk_side' || effectiveAction === 'walk_front';
  const showEmote: EmoteKind | null = isReadyReturn ? 'sparkle' : emote;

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
      className={[
        'caizong-char',
        `scene-${scene}`,
        `action-${effectiveAction}`,
        `tint-${tint}`,
        smallCanvas ? 'is-small-canvas' : '',
        isWalking ? 'is-walking' : '',
        facing === 'left' ? 'is-flipped' : '',
      ].filter(Boolean).join(' ')}
      style={{
        left: `${pos.x * 100}%`,
        top: `${pos.y * 100}%`,
        width: `${widthPct}%`,
      }}
      onClick={handleClick}
      aria-label={isReadyReturn ? '菜总回来啦，点击迎接' : '逗一逗菜总'}
    >
      {!hideShadow && (
        <img className="caizong-shadow" src={SHADOW_SRC} alt="" draggable={false} />
      )}
      <span className="caizong-body" key={pokeSeq > 0 ? `poke-${pokeSeq}` : 'base'} data-poked={pokeSeq > 0 ? '1' : '0'}>
        <img className="caizong-sprite" src={src} alt="菜总" draggable={false} />
      </span>
      {showEmote && <EmoteBubble kind={showEmote} />}
    </button>
  );
});

export type { CharacterAction, EmoteKind } from '../game/sceneState';
