import { CUES, DEFAULTS, makePatch, renderPatch, SoundPlayer, type Rendered } from 'quiet-fx';

const player = new SoundPlayer();
const cache = new Map<string, Rendered>();
let muted = false;

function cueById(id: string) {
  return CUES.find((cue) => cue.id === id) ?? null;
}

export async function playQuietCue(id: string, volume = 0.35): Promise<boolean> {
  if (muted) return false;
  const cue = cueById(id);
  if (!cue) return false;
  let rendered = cache.get(id);
  if (!rendered) {
    rendered = renderPatch(makePatch(cue, { ...DEFAULTS, variant: 'Light', shape: 'Natural' }));
    cache.set(id, rendered);
  }
  player.setVolume(volume);
  if (!(await player.enable())) return false;
  player.play(rendered);
  return true;
}

export function setQuietMuted(next: boolean): void {
  muted = next;
  if (next) player.mute();
}
