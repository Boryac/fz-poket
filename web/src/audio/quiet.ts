// 程序化 UI 音效（quiet-fx）只在用户触发 cue（商店购买、设置页试听）时才需要，
// 入口不再静态携带 catalog+engine+materials（约 40KB raw）：首次使用时再动态加载。
import type { Rendered } from 'quiet-fx';

type Engine = typeof import('quiet-fx');

let engine: Engine | null = null;
let enginePromise: Promise<Engine> | null = null;
let player: InstanceType<Engine['SoundPlayer']> | null = null;
let muted = false;
const cache = new Map<string, Rendered>();

function loadEngine(): Promise<Engine> {
  if (!enginePromise) enginePromise = import('quiet-fx');
  return enginePromise;
}

async function ensurePlayer(): Promise<InstanceType<Engine['SoundPlayer']> | null> {
  const mod = await loadEngine();
  engine = mod;
  if (!player) player = new mod.SoundPlayer();
  return player;
}

export async function playQuietCue(id: string, volume = 0.35): Promise<boolean> {
  if (muted) return false;
  const mod = await loadEngine();
  const cue = mod.CUES.find((item) => item.id === id) ?? null;
  if (!cue) return false;
  let rendered = cache.get(id);
  if (!rendered) {
    rendered = mod.renderPatch(mod.makePatch(cue, { ...mod.DEFAULTS, variant: 'Light', shape: 'Natural' }));
    cache.set(id, rendered);
  }
  const player = await ensurePlayer();
  if (!player) return false;
  player.setVolume(volume);
  if (!(await player.enable())) return false;
  player.play(rendered);
  return true;
}

export function setQuietMuted(next: boolean): void {
  muted = next;
  if (engine && player && next) player.mute();
}
