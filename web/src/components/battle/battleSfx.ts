import * as sfx from '@/vendor/openpack/sfx';
import { useGameStore } from '@/store/useGameStore';

let ctxRef: AudioContext | null = null;

function isEnabled(): boolean {
  try {
    return useGameStore.getState().soundEnabled;
  } catch {
    return true;
  }
}

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctxRef) {
    try {
      ctxRef = new Ctor();
    } catch {
      return null;
    }
  }
  if (ctxRef.state === 'suspended') {
    void ctxRef.resume().catch(() => {});
  }
  return ctxRef;
}

function tone(
  freq: number,
  duration: number,
  type: OscillatorType = 'triangle',
  gainVal = 0.08,
  delay = 0,
  endFreq?: number,
): void {
  if (!isEnabled()) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  } catch {
    // ignore WebAudio errors in headless/restricted environments
  }
}

export const battleSfx = {
  starMerge(star: 2 | 3) {
    if (!isEnabled()) return;
    if (star === 3) {
      sfx.chime(5);
      tone(523.25, 0.22, 'triangle', 0.1, 0, 1046.5);
      tone(783.99, 0.26, 'sine', 0.09, 0.07, 1567.98);
      tone(1046.5, 0.35, 'sine', 0.09, 0.14);
    } else {
      sfx.chime(3);
      tone(440, 0.18, 'triangle', 0.08, 0, 880);
      tone(659.25, 0.22, 'sine', 0.07, 0.06);
    }
  },
  skill(skill: 'break' | 'swap' | 'wager' | 'sabotage') {
    if (!isEnabled()) return;
    if (skill === 'break') {
      tone(880, 0.16, 'sawtooth', 0.07, 0, 220);
      tone(1320, 0.12, 'triangle', 0.06, 0.05, 660);
    } else if (skill === 'swap') {
      tone(392, 0.18, 'sine', 0.08, 0, 784);
      tone(587.33, 0.18, 'sine', 0.06, 0.08, 392);
    } else if (skill === 'wager') {
      tone(293.66, 0.24, 'sawtooth', 0.08, 0, 880);
      tone(587.33, 0.28, 'triangle', 0.09, 0.06, 1174.66);
    } else {
      tone(196, 0.26, 'sawtooth', 0.08, 0, 98);
      tone(277.18, 0.22, 'sine', 0.06, 0.05, 138);
    }
  },
  correct(streak = 1) {
    if (!isEnabled()) return;
    const base = 523.25 * Math.pow(1.06, Math.min(streak - 1, 6));
    tone(base, 0.13, 'triangle', 0.08, 0);
    tone(base * 1.25, 0.18, 'sine', 0.08, 0.06);
  },
  wrong() {
    if (!isEnabled()) return;
    tone(220, 0.16, 'sawtooth', 0.06, 0, 146.83);
    tone(164.81, 0.2, 'sawtooth', 0.05, 0.08, 110);
  },
  damage(heavy = false) {
    if (!isEnabled()) return;
    tone(heavy ? 110 : 146.83, heavy ? 0.3 : 0.2, 'sawtooth', heavy ? 0.11 : 0.08, 0, 48);
  },
  prismatic() {
    if (!isEnabled()) return;
    sfx.chime(6);
    tone(659.25, 0.24, 'sine', 0.08, 0, 1318.5);
    tone(987.77, 0.28, 'triangle', 0.08, 0.08, 1975.5);
  },
  victory() {
    if (!isEnabled()) return;
    sfx.rewardBurst();
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      tone(f, 0.24, 'triangle', 0.08, idx * 0.07);
    });
  },
  eliminated() {
    if (!isEnabled()) return;
    tone(220, 0.28, 'sawtooth', 0.09, 0, 73.42);
    tone(146.83, 0.36, 'triangle', 0.08, 0.12, 55);
  },
  shopRoll() {
    if (!isEnabled()) return;
    sfx.uiTap();
    tone(480, 0.07, 'sine', 0.05, 0, 640);
  },
  buy() {
    if (!isEnabled()) return;
    sfx.cardTap(1);
    tone(587.33, 0.1, 'triangle', 0.06, 0, 880);
  },
  surrender() {
    if (!isEnabled()) return;
    tone(196, 0.22, 'triangle', 0.06, 0, 110);
  },
  turnStart() {
    if (!isEnabled()) return;
    tone(587.33, 0.11, 'sine', 0.07, 0);
    tone(880, 0.16, 'triangle', 0.08, 0.07);
  },
};
