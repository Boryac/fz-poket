export type DioramaSfxName = 'intro_whoosh' | 'lantern_ignite' | 'camera_swoosh';

let audioCtx: AudioContext | null = null;
let isMuted = false;
let ambientActive = false;
let ambientAudio: HTMLAudioElement | null = null;
let ambientSynthStop: (() => void) | null = null;
const unavailableUrls = new Set<string>();

function getAudioContextClass(): typeof AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    return win.AudioContext ?? win.webkitAudioContext ?? null;
  } catch {
    return null;
  }
}

function ensureAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctor = getAudioContextClass();
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playSynthSfx(name: DioramaSfxName): void {
  try {
    if (isMuted) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (name === 'intro_whoosh') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.35);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.75);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.8);
      return;
    }

    if (name === 'lantern_ignite') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(528, now);
      osc.frequency.exponentialRampToValueAtTime(792, now + 0.18);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.48);
      return;
    }

    // camera_swoosh
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.28);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  } catch {
    // Fail-safe: never throw
  }
}

function startSynthAmbient(): void {
  try {
    if (ambientSynthStop || isMuted) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.03, now + 1.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);

    ambientSynthStop = () => {
      try {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
        osc.stop(t + 0.45);
      } catch {
        // ignore
      }
      ambientSynthStop = null;
    };
  } catch {
    // Fail-safe: never throw
  }
}

export function unlockAudio(): void {
  try {
    ensureAudioContext();
  } catch {
    // Fail-safe: never throw
  }
}

export function playSfx(name: DioramaSfxName): void {
  try {
    if (isMuted) return;
    const url = `/audio/${name}.mp3`;
    if (typeof Audio === 'undefined' || unavailableUrls.has(url)) {
      playSynthSfx(name);
      return;
    }

    const audio = new Audio(url);
    audio.volume = 0.55;
    audio.addEventListener(
      'error',
      () => {
        unavailableUrls.add(url);
      },
      { once: true },
    );
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        unavailableUrls.add(url);
        playSynthSfx(name);
      });
    }
  } catch {
    playSynthSfx(name);
  }
}

export function startAmbient(): void {
  try {
    ambientActive = true;
    if (isMuted) return;

    const url = '/audio/ambient_fuzhou.mp3';
    if (typeof Audio === 'undefined' || unavailableUrls.has(url)) {
      startSynthAmbient();
      return;
    }

    if (!ambientAudio) {
      ambientAudio = new Audio(url);
      ambientAudio.loop = true;
      ambientAudio.volume = 0.22;
      ambientAudio.addEventListener(
        'error',
        () => {
          unavailableUrls.add(url);
          ambientAudio = null;
          if (ambientActive && !isMuted) {
            startSynthAmbient();
          }
        },
        { once: true },
      );
    }

    ambientAudio.muted = isMuted;
    const playPromise = ambientAudio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        unavailableUrls.add(url);
        ambientAudio = null;
        if (ambientActive && !isMuted) {
          startSynthAmbient();
        }
      });
    }
  } catch {
    startSynthAmbient();
  }
}

export function fadeOutAmbient(): void {
  try {
    ambientActive = false;
    if (ambientAudio) {
      ambientAudio.pause();
      ambientAudio.currentTime = 0;
    }
    if (ambientSynthStop) {
      ambientSynthStop();
    }
  } catch {
    // Fail-safe: never throw
  }
}

export function setMuted(muted: boolean): void {
  try {
    isMuted = muted;
    if (ambientAudio) {
      ambientAudio.muted = muted;
    }
    if (muted) {
      if (ambientSynthStop) {
        ambientSynthStop();
      }
    } else if (ambientActive && !ambientAudio) {
      startAmbient();
    }
  } catch {
    // Fail-safe: never throw
  }
}
