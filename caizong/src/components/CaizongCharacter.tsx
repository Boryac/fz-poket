// 菜总角色：2D 重绘版（character/ 里的 WebP），绝不回退旧 3D 黏土版。
// idle 使用单帧静态图：多帧 idle.webp 的帧矩形不稳定，播放时会「鬼畜」抖动。
// 动作 WebP 播完后由 sceneState 定时切回静态 idle；微动作交给 CSS 呼吸。
import { memo } from 'react';
import { useScene } from '../game/sceneState';
import '../styles/scene.css';

const SRC: Record<Exclude<import('../game/sceneState').CharacterAction, 'idle'>, string> = {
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
  walk_out: 'assets/caizong-v1/character/caizong_walk_out.webp',
  return: 'assets/caizong-v1/character/caizong_return.webp',
};

const IDLE_SRC = 'assets/caizong-v1/character/caizong_front.webp';
const SHADOW_SRC = 'assets/caizong-v1/character/caizong_shadow.webp';

interface Props {
  /** 覆盖 sceneState 的动作（例如首页活动切换时由 HomeScreen 写入） */
  overrideAction?: import('../game/sceneState').CharacterAction | null;
  notify?: (msg: string) => void;
}

export const CaizongCharacter = memo(function CaizongCharacter({ overrideAction = null }: Props) {
  const scene = useScene((s) => s.scene);
  const action = useScene((s) => s.action);
  const effective = overrideAction ?? action;
  const src = effective === 'idle' ? IDLE_SRC : SRC[effective];
  // walk_out/return 是 640×640，其余是 800×800：按 80% 显示，避免切换时角色突然变大。
  const smallCanvas = effective === 'return' || effective === 'walk_out';

  return (
    <div className={`caizong-char scene-${scene}${smallCanvas ? ' is-small-canvas' : ''}`}>
      <img className="caizong-shadow" src={SHADOW_SRC} alt="" draggable={false} />
      <img className="caizong-sprite" src={src} alt="菜总" draggable={false} />
    </div>
  );
});

export type { CharacterAction } from '../game/sceneState';
