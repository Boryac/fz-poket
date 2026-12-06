// sfx.ts — 纯合成 Web Audio 音效服务（移植 openpack src/sfx.js 的信号链与撕包/揭示 cues，
// 剥离 BGM beds 与采样层：不引用任何音频资产，避免引入 Pokémon 素材；PRD 要求原创/合成）。
// 单例：import 后调 kickAudio()（用户手势内）解锁；setMute 接 store.soundEnabled。
// 信号链: voice → master(userVol) → HP45×2 → limiter → makeup → destination；并联 reverb。
// 参考: vendor/openpack/src/sfx.js (无许可证, 学习项目复用)

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let makeup: GainNode | null = null;
let reverbIn: GainNode | null = null;
let userVol = 0.85;
let muted = false;
let gestureSeen = false;

// 撕包 loop 状态
let tearLoop: { src: AudioBufferSourceNode; gain: GainNode; bp: BiquadFilterNode } | null = null;
let tearNoteIdx = -1;
const TEAR_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];

// Recorded foley (Kenney / OpenGameArt, CC0) is loaded from /audio/sfx.
// Synthetic cues remain the fallback when a sample is missing or decoding fails.
let sampleBank = new Map<string, AudioBuffer[]>();
let sampleLoad: Promise<void> | null = null;

// 只预载实际会触发的 cue；其余采样按需回退到合成音，避免首屏拉 1.4MB WAV。
const PRELOAD_CUES = new Set([
  'ui_tap', 'ui_toggle', 'sheet_snap', 'fence_enter',
  'reward_burst', 'chime', 'shop_buy', 'reject',
]);

function live(): AudioContext | null {
  if (!gestureSeen || !ctx || ctx.state !== 'running') return null;
  return ctx;
}

function buildGraph(c: AudioContext): void {
  master = c.createGain();
  master.gain.value = muted ? 0 : userVol;
  const hp1 = c.createBiquadFilter(); hp1.type = 'highpass'; hp1.frequency.value = 45;
  const hp2 = c.createBiquadFilter(); hp2.type = 'highpass'; hp2.frequency.value = 45;
  const lim = c.createDynamicsCompressor();
  lim.threshold.value = -3; lim.knee.value = 3; lim.ratio.value = 8; lim.attack.value = 0.006; lim.release.value = 0.2;
  makeup = c.createGain(); makeup.gain.value = 1.2;
  master.connect(hp1); hp1.connect(hp2); hp2.connect(lim); lim.connect(makeup); makeup.connect(c.destination);
  // 并联 reverb（2s 衰减噪声 IR）
  reverbIn = c.createGain(); reverbIn.gain.value = 1;
  const conv = c.createConvolver();
  const irLen = c.sampleRate * 2;
  const ir = c.createBuffer(2, irLen, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.4);
  }
  conv.buffer = ir;
  const rhp = c.createBiquadFilter(); rhp.type = 'highpass'; rhp.frequency.value = 240;
  const rlp = c.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 10000;
  const wet = c.createGain(); wet.gain.value = 0.22;
  reverbIn.connect(conv); conv.connect(rhp); rhp.connect(rlp); rlp.connect(wet); wet.connect(master);
}

function preloadSamples(): Promise<void> {
  if (!ctx || sampleLoad) return sampleLoad ?? Promise.resolve();
  sampleLoad = (async () => {
    try {
      const res = await fetch('/audio/sfx/manifest.json', { cache: 'force-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as Record<string, string[]>;
      const entries = await Promise.all(
        Object.entries(manifest)
          .filter(([cue]) => PRELOAD_CUES.has(cue))
          .map(async ([cue, files]) => {
            const buffers = await Promise.all(
              files.map(async (file) => {
                try {
                  const audio = await fetch(`/audio/sfx/${file}`, { cache: 'force-cache' });
                  if (!audio.ok) return null;
                  return await ctx!.decodeAudioData(await audio.arrayBuffer());
                } catch {
                  return null;
                }
              }),
            );
            return [cue, buffers.filter((item): item is AudioBuffer => item !== null)] as const;
          }),
      );
      sampleBank = new Map(entries.filter(([, buffers]) => buffers.length > 0));
    } catch {
      // Keep synthetic fallback; audio is enhancement, never a blocker.
      sampleLoad = null;
    }
  })();
  return sampleLoad;
}

function playSample(cue: string, gain = 0.4): boolean {
  const c = live();
  const buffers = sampleBank.get(cue);
  if (!c || !buffers?.length) return false;
  const src = c.createBufferSource();
  src.buffer = buffers[Math.floor(Math.random() * buffers.length)];
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(g);
  g.connect(master!);
  src.start();
  return true;
}

export function kickAudio(): Promise<boolean> {
  gestureSeen = true;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return Promise.resolve(false);
    ctx = new AC();
    buildGraph(ctx);
    void preloadSamples();
  }
  if (ctx.state === 'suspended') {
    return ctx.resume()
      .then(() => {
        void preloadSamples();
        if (!musicStarted && scene !== 'silent') startMusic(scene);
        if (pendingScene) startMusic(pendingScene);
        return true;
      })
      .catch(() => false);
  }
  if (!musicStarted && scene !== 'silent') startMusic(scene);
  if (pendingScene) startMusic(pendingScene);
  return Promise.resolve(ctx.state === 'running');
}

export function setVolume(frac: number): void {
  userVol = Math.max(0, Math.min(1, frac));
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : userVol, ctx.currentTime, 0.03);
}
export function setMute(m: boolean): void {
  muted = m;
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : userVol, ctx.currentTime, 0.03);
  for (const [sceneName, el] of beds) rampElVolume(el, musicTarget(sceneName), 0.25);
}
export function isMuted(): boolean { return muted; }

function noiseBuffer(c: AudioContext, sec: number): AudioBuffer {
  const b = c.createBuffer(1, Math.max(1, c.sampleRate * sec), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function voice(c: AudioContext, opts: { type?: OscillatorType; freq: number; freqEnd?: number; dur: number; gain?: number; send?: number; when?: number }): void {
  const t = c.currentTime + (opts.when ?? 0);
  const o = c.createOscillator();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(opts.freq, t);
  if (opts.freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t + opts.dur);
  const g = c.createGain();
  const peak = opts.gain ?? 0.3;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
  o.connect(g); g.connect(master!);
  if (opts.send && reverbIn) { const s = c.createGain(); s.gain.value = opts.send; g.connect(s); s.connect(reverbIn); }
  o.start(t); o.stop(t + opts.dur + 0.05);
}

function noiseHit(c: AudioContext, opts: { dur: number; gain?: number; hp?: number; bp?: number; q?: number; send?: number }): void {
  const t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, opts.dur + 0.05);
  let node: AudioNode = src;
  if (opts.hp) { const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = opts.hp; node.connect(f); node = f; }
  if (opts.bp) { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = opts.bp; f.Q.value = opts.q ?? 1; node.connect(f); node = f; }
  const g = c.createGain();
  g.gain.setValueAtTime(opts.gain ?? 0.3, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
  node.connect(g); g.connect(master!);
  if (opts.send && reverbIn) { const s = c.createGain(); s.gain.value = opts.send; g.connect(s); s.connect(reverbIn); }
  src.start(t); src.stop(t + opts.dur + 0.05);
}

export function grab(): void {
  const c = live(); if (!c) return;
  noiseHit(c, { dur: 0.06, gain: 0.12, hp: 900 });
}

export function tearStart(tier = 0): void {
  const c = live(); if (!c || tearLoop) return;
  const tg = Math.max(0, Math.min(1, (tier - 3) / 6));
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, 2); src.loop = true;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 4000 + tg * 1200; bp.Q.value = 0.8;
  const gain = c.createGain(); gain.gain.value = 0;
  src.connect(hp); hp.connect(bp); bp.connect(gain); gain.connect(master!);
  src.start();
  gain.gain.setTargetAtTime(0.16, c.currentTime, 0.05);
  tearLoop = { src, gain, bp };
  tearNoteIdx = -1;
}

export function tearMove(intensity = 0.5, progress: number | null = null): void {
  const c = live(); if (!c || !tearLoop) return;
  tearLoop.gain.gain.setTargetAtTime(0.1 + intensity * 0.2, c.currentTime, 0.04);
  if (progress != null) {
    const idx = Math.min(TEAR_SCALE.length - 1, Math.floor(progress * TEAR_SCALE.length));
    if (idx > tearNoteIdx) {
      tearNoteIdx = idx;
      voice(c, { type: 'triangle', freq: TEAR_SCALE[idx], dur: 0.14, gain: 0.06, send: 0.3 });
    }
  }
}

export function tearEnd(commit = false, intensity = 0.6): void {
  const c = live(); if (!c) return;
  if (tearLoop) {
    const { src, gain } = tearLoop;
    gain.gain.setTargetAtTime(0, c.currentTime, commit ? 0.03 : 0.06);
    src.stop(c.currentTime + 0.3);
    tearLoop = null;
  }
  if (commit) {
    noiseHit(c, { dur: 0.16, gain: 0.3 * intensity, hp: 1200, send: 0.4 });
    for (let i = 0; i < 5; i++) noiseHit(c, { dur: 0.05, gain: 0.1, bp: 2500 + Math.random() * 2500 });
  }
}

export function tearRelease(): void {
  const c = live(); if (!c || !tearLoop) return;
  tearLoop.gain.gain.setTargetAtTime(0, c.currentTime, 0.06);
}

export function rejectTone(): void {
  const c = live(); if (!c) return;
  voice(c, { type: 'square', freq: 220, freqEnd: 140, dur: 0.16, gain: 0.08 });
}

export function reseal(): void {
  const c = live(); if (!c) return;
  noiseHit(c, { dur: 0.12, gain: 0.1, hp: 600 });
}

export function burst(power = 0.7, tier = 5): void {
  const c = live(); if (!c) return;
  const tg = Math.max(0, Math.min(1, (tier - 4) / 5));
  voice(c, { type: 'sine', freq: 90 + tg * 20, freqEnd: 34, dur: 0.5, gain: 0.5 * power });
  noiseHit(c, { dur: 0.22, gain: 0.3 * power, hp: 300, send: 0.5 });
}

export function revealImpact(tier = 5): void {
  const c = live(); if (!c) return;
  const tg = Math.max(0, Math.min(1, (tier - 4) / 5));
  voice(c, { type: 'sine', freq: 120, freqEnd: 45, dur: 0.35, gain: 0.3 + tg * 0.2 });
  noiseHit(c, { dur: 0.12, gain: 0.16, hp: 800, send: 0.4 });
}

export function riser(tier = 5, ms = 600): void {
  const c = live(); if (!c) return;
  const top = 660 + Math.max(0, tier - 5) * 90;
  voice(c, { type: 'sawtooth', freq: 220, freqEnd: top, dur: ms / 1000, gain: 0.06, send: 0.4 });
}

export function chime(tier = 5): void {
  const c = live(); if (!c) return;
  const lift = Math.max(0, Math.min(4, tier - 5));
  const base = 523.25 * Math.pow(2, lift / 12);
  [0, 4, 7].forEach((semi, i) => {
    voice(c, { type: 'sine', freq: base * Math.pow(2, semi / 12), dur: 0.7, gain: 0.12, send: 0.6, when: i * 0.05 });
  });
}

export function cardTap(depth = 0): void {
  const c = live(); if (!c) return;
  noiseHit(c, { dur: 0.05, gain: 0.1 + depth * 0.05, hp: 1500 });
}

export function flick(): void {
  const c = live(); if (!c) return;
  noiseHit(c, { dur: 0.09, gain: 0.12, hp: 2000, send: 0.2 });
}

// ---------------- BGM（openpack 原版：原生 <audio> 双 bed + 交叉淡化） ----------------
// 不经 WebAudio 路由（规避 iOS createMediaElementSource 全静音 bug），音量直接补间 el.volume。
// open 主题：intro 播 OPEN_INTRO_SEC 秒后 quick-fade 并 hold，撕开时 resumeOpenTheme() 释放。
// 故事模式：每幕一支 BGM，切幕用 setMusicScene 交叉淡化。
const MUSIC_BASE = 0.5;
export type MusicScene = 'open' | 'story1' | 'story2' | 'story3' | 'story4' | 'story5' | 'silent';
const MUSIC_SRC: Record<Exclude<MusicScene, 'silent'>, string> = {
  open: '/audio/bgm-open.mp3',
  story1: '/audio/story/bgm-act1.mp3',
  story2: '/audio/story/bgm-act2.mp3',
  story3: '/audio/story/bgm-act3.mp3',
  story4: '/audio/story/bgm-act4.mp3',
  story5: '/audio/story/bgm-act5.mp3',
};

let scene: MusicScene = 'silent';
let musicStarted = false;
let musicEnabled = true;
// 播放被浏览器手势策略拒绝时挂起，下次用户手势（kickAudio）再补播，避免「BGM 消失」。
let pendingScene: MusicScene | null = null;
const beds = new Map<MusicScene, HTMLAudioElement>();
const ramps = new Map<HTMLAudioElement, number>();
let openHoldHandler: (() => void) | null = null;
let openPauseTimer: number | null = null;
const OPEN_INTRO_SEC = 6.1;
const OPEN_FADE = 0.25;

function bedEl(s: MusicScene): HTMLAudioElement | null {
  if (s === 'silent') return null;
  let el = beds.get(s);
  if (!el) {
    el = new Audio(MUSIC_SRC[s]);
    el.loop = true;
    // 只在撕包手势后播放时才流式加载；'auto' 会在进页面时预拉整首 4.9MB。
    el.preload = 'metadata';
    el.volume = 0;
    beds.set(s, el);
  }
  return el;
}

function musicTarget(s: MusicScene): number {
  if (!musicEnabled || muted || s === 'silent') return 0;
  return userVol * MUSIC_BASE;
}

// 30ms 音量补间（openpack 同法）
function rampElVolume(el: HTMLAudioElement, target: number, seconds = 0.6): void {
  const prev = ramps.get(el);
  if (prev != null) window.clearInterval(prev);
  const steps = Math.max(1, Math.round((seconds * 1000) / 30));
  let i = 0;
  const from = el.volume;
  const id = window.setInterval(() => {
    i += 1;
    const t = Math.min(1, i / steps);
    try { el.volume = Math.max(0, Math.min(1, from + (target - from) * t)); } catch { /* ignore */ }
    if (t >= 1) { window.clearInterval(id); ramps.delete(el); }
  }, 30);
  ramps.set(el, id);
}

function clearOpenHold(): void {
  const bed = beds.get('open');
  if (bed && openHoldHandler) bed.removeEventListener('timeupdate', openHoldHandler);
  openHoldHandler = null;
  if (openPauseTimer != null) { window.clearTimeout(openPauseTimer); openPauseTimer = null; }
}

/** 播放 bed；被手势策略拒绝时记下场景，等下次 kickAudio 补播。 */
function playBed(el: HTMLAudioElement, s: MusicScene): void {
  el.play()
    .then(() => { pendingScene = null; })
    .catch(() => { pendingScene = s; });
}

function startMusic(s: MusicScene): void {
  if (musicStarted || s === 'silent' || !musicEnabled || muted) return;
  const el = bedEl(s);
  if (!el) return;
  musicStarted = true;
  el.currentTime = 0;
  playBed(el, s);
  rampElVolume(el, musicTarget(s), 1.2);
}

export function setMusicEnabled(on: boolean): void {
  musicEnabled = on;
  for (const [s, el] of beds) rampElVolume(el, musicTarget(s), 0.4);
}

export function setMusicScene(s: MusicScene, seconds = 1.6): void {
  if (s === scene) return;
  const prev = scene;
  scene = s;
  if (!musicStarted) {
    if (s !== 'silent' && ctx?.state === 'running') {
      const el = bedEl(s);
      if (el) {
        musicStarted = true;
        el.currentTime = 0;
        playBed(el, s);
        rampElVolume(el, musicTarget(s), 0.8);
      }
    }
    return;
  }
  if (s !== 'silent') {
    const el = bedEl(s);
    if (el) {
      try { el.currentTime = 0; } catch { /* ignore */ }
      playBed(el, s);
      rampElVolume(el, musicTarget(s), Math.max(0.05, seconds / 3));
    }
  }
  if (prev !== 'silent') {
    const old = beds.get(prev);
    if (old) {
      rampElVolume(old, 0, Math.max(0.05, seconds / 3));
      window.setTimeout(() => { if (scene !== prev) { try { old.pause(); } catch { /* ignore */ } } }, seconds * 1000 + 200);
    }
  }
}

export function startOpenTheme(introSec = OPEN_INTRO_SEC): void {
  setMusicScene('open', 0.9);
  const bed = beds.get('open');
  if (!bed) return;
  clearOpenHold();
  openHoldHandler = () => {
    if (!bed || bed.currentTime < introSec) return;
    clearOpenHold();
    rampElVolume(bed, 0, OPEN_FADE / 3);
    openPauseTimer = window.setTimeout(() => {
      openPauseTimer = null;
      try { bed.pause(); } catch { /* ignore */ }
    }, OPEN_FADE * 1000 + 60);
  };
  bed.addEventListener('timeupdate', openHoldHandler);
}

export function resumeOpenTheme(): void {
  const bed = beds.get('open');
  const wasHeld = openPauseTimer != null || !!bed?.paused;
  clearOpenHold();
  if (scene !== 'open' || !bed) return;
  if (wasHeld) { try { bed.volume = 0; } catch { /* ignore */ } }
  if (bed.paused) playBed(bed, 'open');
  rampElVolume(bed, musicTarget('open'), OPEN_FADE / 3);
}

export function silenceMusic(seconds = 1.2): void {
  clearOpenHold();
  if (scene === 'silent') return;
  scene = 'silent';
  if (!musicStarted) return;
  for (const el of beds.values()) rampElVolume(el, 0, Math.max(0.05, seconds / 3));
  window.setTimeout(() => {
    if (scene === 'silent') for (const el of beds.values()) { try { el.pause(); } catch { /* ignore */ } }
  }, seconds * 1000 + 200);
}

export function duck(depth = 0.3, holdMs = 650, releaseMs = 800): void {
  for (const [s, el] of beds) {
    rampElVolume(el, musicTarget(s) * depth, 0.15);
    window.setTimeout(() => rampElVolume(el, musicTarget(s), releaseMs / 1000), holdMs);
  }
}

/** 故事模式：切到第 act 幕的 BGM（1–5），离开剧情页时用 silenceMusic 停。 */
export function playStoryMusic(act: number): void {
  if (act < 1 || act > 5) return;
  setMusicScene(`story${act}` as MusicScene, 0.8);
}

// 故事模式一次性音效：翻页 / 落印（MP3，独立元素，不进 WebAudio 采样层）
const STORY_SFX_SRC: Record<'page' | 'seal', string> = {
  page: '/audio/story/sfx-page.mp3',
  seal: '/audio/story/sfx-seal.mp3',
};
const storySfxEls = new Map<'page' | 'seal', HTMLAudioElement>();

export function playStorySfx(name: 'page' | 'seal'): void {
  if (!musicEnabled || muted) return;
  const src = STORY_SFX_SRC[name];
  let el = storySfxEls.get(name);
  if (!el) {
    el = new Audio(src);
    el.preload = 'auto';
    storySfxEls.set(name, el);
  }
  try { el.currentTime = 0; } catch { /* ignore */ }
  el.volume = userVol * 0.6;
  el.play().catch(() => {});
}

// 缺失 cue：刮擦（包内面轻蹭）与星尘
export function scratch(intensity = 0.4): void {
  const c = live(); if (!c) return;
  noiseHit(c, { dur: 0.05, gain: 0.06 + intensity * 0.08, hp: 2400, send: 0.15 });
}

export function sparkleDust(count = 10): void {
  const c = live(); if (!c) return;
  for (let i = 0; i < Math.min(count, 8); i++) {
    voice(c, { type: 'sine', freq: 4200 + Math.random() * 3200, dur: 0.12, gain: 0.03, send: 0.5, when: i * 0.03 });
  }
}
// ---------------- page-level cues (Quiet FX / SFXMint roles) ----------------
export function uiTap(): void {
  if (playSample('ui_tap', 0.22)) return;
  const c = live();
  if (c) voice(c, { type: 'sine', freq: 660, dur: 0.06, gain: 0.05, send: 0.1 });
}

export function uiToggle(): void {
  if (playSample('ui_toggle', 0.25)) return;
  const c = live();
  if (c) {
    voice(c, { type: 'sine', freq: 520, dur: 0.05, gain: 0.045 });
    voice(c, { type: 'sine', freq: 780, dur: 0.07, gain: 0.04, when: 0.045 });
  }
}

export function sheetSnap(): void {
  if (playSample('sheet_snap', 0.35)) return;
  const c = live();
  if (c) noiseHit(c, { dur: 0.07, gain: 0.08, hp: 700 });
}

export function fenceEnter(): void {
  if (playSample('fence_enter', 0.28)) return;
  const c = live();
  if (c) voice(c, { type: 'sine', freq: 480, freqEnd: 720, dur: 0.18, gain: 0.04, send: 0.4 });
}

export function rewardBurst(): void {
  if (playSample('reward_burst', 0.55)) {
    playSample('chime', 0.35);
    return;
  }
  burst(0.8, 7);
  chime(7);
}

export function shopBuy(): void {
  if (playSample('shop_buy', 0.45)) return;
  chime(6);
  sparkleDust(6);
}

export function errorCue(): void {
  if (playSample('reject', 0.3)) return;
  rejectTone();
}

// QA 可观测：音频上下文与 BGM bed 状态
export function audioStatus(): unknown {
  return {
    ctx: ctx?.state ?? 'none',
    muted,
    musicEnabled,
    scene,
    musicStarted,
    sampleCues: sampleBank.size,
    beds: [...beds.entries()].map(([s, el]) => ({
      scene: s,
      paused: el.paused,
      volume: Number(el.volume.toFixed(2)),
      time: Number(el.currentTime.toFixed(1)),
    })),
  };
}

if (typeof window !== 'undefined') {
  (window as unknown as { __fzsfx?: unknown }).__fzsfx = { audioStatus };
}
