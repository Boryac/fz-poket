#!/usr/bin/env python3
"""
Synthesize 4 Eastern-cinematic stereo audio soundscapes for the Fuzhou Diorama
using pure Python stdlib DSP + ffmpeg (192kbps stereo MP3, 44.1kHz).

Outputs under web/public/audio/:
  1. intro_whoosh.mp3    (~2.8s)  - Scroll unfurl + wind sweep + Guqin glissando + bronze bell
  2. lantern_ignite.mp3  (~1.6s)  - Warm flame whoomp + jade chime triad + gold-dust droplets
  3. camera_swoosh.mp3   (~1.3s)  - Silky stereo wind swoosh + bamboo flute swell + Guqin harmonic
  4. ambient_fuzhou.mp3  (~24.0s) - Seamless loopable Min River water/breeze + sparse meditative Guqin
"""

from __future__ import annotations

import array
import math
import os
import random
import shutil
import subprocess
import sys
import wave
from pathlib import Path

SR = 44100
TWO_PI = 2.0 * math.pi

REPO_ROOT = Path(__file__).resolve().parent.parent
AUDIO_OUT_DIR = REPO_ROOT / "web" / "public" / "audio"

# D major pentatonic frequencies (Hz)
NOTES = {
    "D3": 146.832,
    "A3": 220.000,
    "D4": 293.665,
    "E4": 329.628,
    "F#4": 369.994,
    "A4": 440.000,
    "B4": 493.883,
    "D5": 587.330,
    "E5": 659.255,
    "F#5": 739.989,
    "A5": 880.000,
    "B5": 987.767,
    "D6": 1174.659,
    "F#6": 1479.978,
    "A6": 1760.000,
    "B6": 1975.533,
    "D7": 2349.318,
    "E7": 2637.020,
    "F#7": 2959.955,
    "A7": 3520.000,
}


def find_ffmpeg() -> str:
    preferred = Path(r"D:\Developer\Scoop\shims\ffmpeg.exe")
    if preferred.exists():
        return str(preferred)
    found = shutil.which("ffmpeg")
    if found:
        return found
    raise FileNotFoundError("ffmpeg not found in D:\\Developer\\Scoop\\shims\\ffmpeg.exe or PATH")


def make_stereo_buffer(n_samples: int) -> tuple[list[float], list[float]]:
    return [0.0] * n_samples, [0.0] * n_samples


def pan_gains(pan: float) -> tuple[float, float]:
    """Equal-power panning: pan in [-1.0 (left), +1.0 (right)]."""
    p = max(-1.0, min(1.0, pan))
    angle = (p + 1.0) * 0.25 * math.pi
    return math.cos(angle), math.sin(angle)


def add_mono_to_stereo(
    buf_l: list[float],
    buf_r: list[float],
    mono: list[float],
    start_sample: int,
    gain: float = 1.0,
    pan: float = 0.0,
) -> None:
    gl, gr = pan_gains(pan)
    gl *= gain
    gr *= gain
    n_total = len(buf_l)
    n_mono = len(mono)
    end = min(n_total, start_sample + n_mono)
    if start_sample >= n_total or end <= 0:
        return
    src_start = max(0, -start_sample)
    dst_start = max(0, start_sample)
    count = end - dst_start
    for i in range(count):
        s = mono[src_start + i]
        buf_l[dst_start + i] += s * gl
        buf_r[dst_start + i] += s * gr


class PinkNoise:
    """Paul Kellet's refined 7-stage pink noise filter (-3dB/octave)."""

    def __init__(self, rng: random.Random) -> None:
        self.rng = rng
        self.b0 = 0.0
        self.b1 = 0.0
        self.b2 = 0.0
        self.b3 = 0.0
        self.b4 = 0.0
        self.b5 = 0.0
        self.b6 = 0.0

    def next(self) -> float:
        w = self.rng.uniform(-1.0, 1.0)
        self.b0 = 0.99886 * self.b0 + w * 0.0555179
        self.b1 = 0.99332 * self.b1 + w * 0.0750759
        self.b2 = 0.96900 * self.b2 + w * 0.1538520
        self.b3 = 0.86650 * self.b3 + w * 0.3104856
        self.b4 = 0.55000 * self.b4 + w * 0.5329522
        self.b5 = -0.7616 * self.b5 - w * 0.0168980
        pink = self.b0 + self.b1 + self.b2 + self.b3 + self.b4 + self.b5 + self.b6 + w * 0.5362
        self.b6 = w * 0.115926
        return pink * 0.11


class SVFilter:
    """Chamberlin State-Variable Filter (simultaneous LP, BP, HP)."""

    def __init__(self) -> None:
        self.lp = 0.0
        self.bp = 0.0

    def process(self, x: float, cutoff_hz: float, q: float = 1.0) -> tuple[float, float, float]:
        fc = max(20.0, min(cutoff_hz, SR * 0.22))
        f = 2.0 * math.sin(math.pi * fc / SR)
        damp = max(0.08, min(1.0 / max(0.5, q), 2.0))
        hp = x - self.lp - damp * self.bp
        self.bp += f * hp
        self.lp += f * self.bp
        return self.lp, self.bp, hp


def karplus_strong_guqin(
    freq: float,
    duration: float,
    rng: random.Random,
    brightness: float = 0.55,
    decay_factor: float = 0.9972,
    pluck_softness: float = 0.4,
    harmonic_mode: bool = False,
) -> list[float]:
    """
    Karplus-Strong plucked string synthesis tuned for warm Guqin/Guzheng timbre.
    Uses fractional delay linear interpolation for accurate intonation and a
    gentle woody body resonance.
    """
    n = int(duration * SR)
    out = [0.0] * n
    period_f = SR / freq
    delay_len = max(4, int(period_f))
    frac = period_f - delay_len

    # Build excitation burst: filtered noise + warm triangle pluck contour
    ring = [0.0] * (delay_len + 2)
    lp_exc = 0.0
    exc_alpha = 0.12 + 0.68 * max(0.0, min(1.0, brightness))
    for i in range(delay_len):
        t_norm = i / delay_len
        if harmonic_mode:
            # Pure glassy Guqin harmonic (泛音)
            s = math.sin(TWO_PI * t_norm) * 0.72 + math.sin(2.0 * TWO_PI * t_norm) * 0.22
            s += rng.uniform(-0.18, 0.18)
        else:
            raw = rng.uniform(-1.0, 1.0)
            lp_exc += exc_alpha * (raw - lp_exc)
            # Soft triangular finger pluck envelope across the string
            tri = 1.0 - abs(2.0 * t_norm - 1.0)
            s = lp_exc * (0.65 + 0.35 * tri) + 0.28 * math.sin(TWO_PI * t_norm)
        ring[i] = s

    # Remove DC from initial buffer
    mean_v = sum(ring[:delay_len]) / delay_len
    for i in range(delay_len):
        ring[i] -= mean_v

    # Soften attack slightly for silk-string feel
    attack_samples = max(16, int((0.004 + 0.012 * pluck_softness) * SR))
    # Frequency-compensated decay so high notes don't vanish too fast
    eff_decay = decay_factor ** (220.0 / max(110.0, freq) * 0.55 + 0.45)
    eff_decay = min(0.9992, max(0.988, eff_decay))

    # Warm wooden soundboard resonance (subtle 2-pole resonator around 310 Hz)
    body_svf = SVFilter()
    idx = 0
    prev = 0.0
    bright_mix = 0.52 + 0.26 * max(0.0, min(1.0, brightness))

    for i in range(n):
        idx_next = (idx + 1) % delay_len
        # Fractional delay interpolation
        curr = ring[idx] * (1.0 - frac) + ring[idx_next] * frac
        # Two-point lowpass damping in feedback loop
        filtered = (bright_mix * curr + (1.0 - bright_mix) * prev) * eff_decay
        prev = curr
        ring[idx] = filtered
        idx = idx_next

        # Body resonance adds woody Guqin warmth
        _, body_bp, _ = body_svf.process(curr, 315.0, q=2.2)
        sample = curr * 0.85 + body_bp * 0.22

        # Smooth attack and gentle tail fade
        if i < attack_samples:
            sample *= i / attack_samples
        if i > n - 2200:
            sample *= (n - i) / 2200.0
        out[i] = sample

    return out


def fm_bell_tone(
    freq: float,
    duration: float,
    partials: list[tuple[float, float, float]],
    fm_index: float = 0.65,
    fm_ratio: float = 2.0,
    detune_hz: float = 0.45,
) -> list[float]:
    """
    Synthesize a warm bronze temple bell or crystalline jade chime.
    partials: list of (ratio, amplitude, decay_rate_per_sec).
    """
    n = int(duration * SR)
    out = [0.0] * n
    attack_s = int(0.006 * SR)
    inv_sr = 1.0 / SR

    for i in range(n):
        t = i * inv_sr
        # Brief mallet-strike FM shimmer that decays quickly
        fm_env = math.exp(-t * 14.0) * fm_index
        mod = fm_env * math.sin(TWO_PI * freq * fm_ratio * t)

        s = 0.0
        for ratio, amp, dec in partials:
            env = math.exp(-t * dec)
            if env < 1e-5:
                continue
            f_p = freq * ratio
            # Detuned pair gives authentic bronze/jade shimmering beat
            p1 = math.sin(TWO_PI * f_p * t + mod * (0.5 if ratio > 1.5 else 1.0))
            p2 = math.sin(TWO_PI * (f_p + detune_hz * (0.5 + 0.3 * ratio)) * t)
            s += amp * env * (0.65 * p1 + 0.35 * p2)

        if i < attack_s:
            s *= i / attack_s
        if i > n - 1800:
            s *= (n - i) / 1800.0
        out[i] = s

    return out


def apply_stereo_reverb(
    buf_l: list[float],
    buf_r: list[float],
    wet: float = 0.24,
    room: float = 0.80,
    damp: float = 0.38,
) -> tuple[list[float], list[float]]:
    """
    Warm damped stereo Schroeder/Freeverb-style reverb (4 parallel damped combs
    + 2 series allpasses per channel with decorrelated prime delay lengths).
    """
    n = len(buf_l)
    combs_l = [1553, 1699, 1877, 2081]
    combs_r = [1583, 1733, 1907, 2113]
    allpass_l = [241, 563]
    allpass_r = [263, 593]

    def process_channel(inp: list[float], comb_lens: list[int], ap_lens: list[int]) -> list[float]:
        acc = [0.0] * n
        fb = max(0.5, min(0.92, room))
        d1 = damp
        d2 = 1.0 - damp

        for dlen in comb_lens:
            cbuf = [0.0] * dlen
            idx = 0
            filt = 0.0
            for i in range(n):
                y = cbuf[idx]
                filt = y * d2 + filt * d1
                cbuf[idx] = inp[i] + filt * fb
                idx += 1
                if idx == dlen:
                    idx = 0
                acc[i] += y * 0.25

        # Two series allpass diffusers
        for dlen in ap_lens:
            abuf = [0.0] * dlen
            idx = 0
            g = 0.5
            for i in range(n):
                x = acc[i]
                buf_out = abuf[idx]
                y = -x + buf_out
                abuf[idx] = x + buf_out * g
                idx += 1
                if idx == dlen:
                    idx = 0
                acc[i] = y

        return acc

    # Slight cross-feed into reverb input for lush stereo cohesion
    in_l = [buf_l[i] * 0.85 + buf_r[i] * 0.15 for i in range(n)]
    in_r = [buf_r[i] * 0.85 + buf_l[i] * 0.15 for i in range(n)]

    rev_l = process_channel(in_l, combs_l, allpass_l)
    rev_r = process_channel(in_r, combs_r, allpass_r)

    dry = 1.0 - wet * 0.35
    out_l = [buf_l[i] * dry + rev_l[i] * wet for i in range(n)]
    out_r = [buf_r[i] * dry + rev_r[i] * wet for i in range(n)]
    return out_l, out_r


def soft_limit_and_normalize(
    buf_l: list[float],
    buf_r: list[float],
    target_peak_db: float = -1.0,
    fade_in_ms: float = 8.0,
    fade_out_ms: float = 40.0,
    soft_drive: float = 1.12,
) -> tuple[list[float], list[float]]:
    n = len(buf_l)
    # Remove any residual DC offset
    dc_l = sum(buf_l) / n
    dc_r = sum(buf_r) / n
    for i in range(n):
        buf_l[i] -= dc_l
        buf_r[i] -= dc_r

    # Find raw peak
    peak = 1e-9
    for i in range(n):
        al = abs(buf_l[i])
        ar = abs(buf_r[i])
        if al > peak:
            peak = al
        if ar > peak:
            peak = ar

    target_lin = 10.0 ** (target_peak_db / 20.0)
    pre_scale = (target_lin / peak) * soft_drive
    tanh_norm = math.tanh(soft_drive)

    out_l = [0.0] * n
    out_r = [0.0] * n
    for i in range(n):
        out_l[i] = math.tanh(buf_l[i] * pre_scale) / tanh_norm * target_lin
        out_r[i] = math.tanh(buf_r[i] * pre_scale) / tanh_norm * target_lin

    # Micro fades to guarantee click-free edges
    fi = int(fade_in_ms * 0.001 * SR)
    fo = int(fade_out_ms * 0.001 * SR)
    for i in range(min(fi, n)):
        g = 0.5 * (1.0 - math.cos(math.pi * i / fi))
        out_l[i] *= g
        out_r[i] *= g
    for i in range(min(fo, n)):
        idx = n - 1 - i
        g = 0.5 * (1.0 - math.cos(math.pi * i / fo))
        out_l[idx] *= g
        out_r[idx] *= g

    return out_l, out_r


def write_wav_and_encode_mp3(
    buf_l: list[float],
    buf_r: list[float],
    mp3_path: Path,
    ffmpeg_bin: str,
) -> None:
    mp3_path.parent.mkdir(parents=True, exist_ok=True)
    wav_path = mp3_path.with_suffix(".tmp.wav")

    n = len(buf_l)
    pcm = array.array("h", [0] * (n * 2))
    for i in range(n):
        sl = max(-1.0, min(1.0, buf_l[i]))
        sr_v = max(-1.0, min(1.0, buf_r[i]))
        pcm[2 * i] = int(round(sl * 32767.0))
        pcm[2 * i + 1] = int(round(sr_v * 32767.0))

    try:
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())

        cmd = [
            ffmpeg_bin,
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(wav_path),
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            "-ar",
            str(SR),
            "-ac",
            "2",
            str(mp3_path),
        ]
        subprocess.run(cmd, check=True)
    finally:
        if wav_path.exists():
            wav_path.unlink()


# ---------------------------------------------------------------------------
# 1. intro_whoosh.mp3 (~2.8s)
# ---------------------------------------------------------------------------
def synth_intro_whoosh() -> tuple[list[float], list[float]]:
    dur = 2.8
    n = int(dur * SR)
    buf_l, buf_r = make_stereo_buffer(n)
    rng = random.Random(202601)
    pink_l = PinkNoise(rng)
    pink_r = PinkNoise(rng)
    pink_scroll = PinkNoise(rng)

    svf_wind_l = SVFilter()
    svf_wind_r = SVFilter()
    svf_scroll = SVFilter()

    sub_phase = 0.0
    inv_sr = 1.0 / SR

    for i in range(n):
        t = i * inv_sr
        u = t / dur

        # Layer 1a: Deep cinematic sub-bass swell (45Hz -> 120Hz -> 55Hz)
        if t < 1.15:
            p = t / 1.15
            # Smooth S-curve rise
            s_curve = 0.5 - 0.5 * math.cos(math.pi * p)
            f_sub = 45.0 + (120.0 - 45.0) * s_curve
        else:
            p = min(1.0, (t - 1.15) / 1.55)
            f_sub = 120.0 - (120.0 - 55.0) * (1.0 - (1.0 - p) ** 1.6)
        sub_phase += TWO_PI * f_sub * inv_sr

        # Sub envelope peaks around 1.15s and blooms out gently
        if t < 1.15:
            sub_env = (t / 1.15) ** 1.35
        else:
            sub_env = math.exp(-(t - 1.15) * 1.95)
        sub_sig = (math.sin(sub_phase) * 0.85 + math.sin(2.0 * sub_phase) * 0.15) * sub_env * 0.44
        buf_l[i] += sub_sig
        buf_r[i] += sub_sig

        # Layer 1b: Resonant stereo wind sweep (filtered pink noise panning & opening cutoff)
        if t < 1.25:
            wp = t / 1.25
            fc_wind = 190.0 + 2250.0 * (wp ** 1.7)
            w_env = math.sin(math.pi * 0.5 * wp) ** 1.2
        else:
            wp = (t - 1.25) / (dur - 1.25)
            fc_wind = 2440.0 * math.exp(-wp * 2.4) + 260.0
            w_env = math.exp(-wp * 2.6)

        lp_l, bp_l, _ = svf_wind_l.process(pink_l.next(), fc_wind * 0.96, q=2.1)
        lp_r, bp_r, _ = svf_wind_r.process(pink_r.next(), fc_wind * 1.05, q=2.1)
        wind_l = (lp_l * 0.42 + bp_l * 0.58) * w_env * 0.58
        wind_r = (lp_r * 0.42 + bp_r * 0.58) * w_env * 0.58

        # Gentle stereo sweep left -> center -> right
        pan_w = -0.45 * math.cos(math.pi * min(1.0, u * 1.35))
        gl, gr = pan_gains(pan_w)
        buf_l[i] += wind_l * gl * 1.25
        buf_r[i] += wind_r * gr * 1.25

        # Layer 2: Crisp scroll-unfurling parchment rustle at 0.0-0.44s
        if t < 0.46:
            sp = t / 0.46
            # Rapid organic paper crinkle modulation
            crinkle = (
                0.55
                + 0.25 * math.sin(TWO_PI * 31.0 * t)
                + 0.20 * math.sin(TWO_PI * 53.0 * t + 1.1)
            )
            s_env = math.sin(math.pi * sp) ** 0.85 * crinkle
            _, bp_s, hp_s = svf_scroll.process(pink_scroll.next(), 2400.0 + 1800.0 * sp, q=1.5)
            scroll_sig = (bp_s * 0.72 + hp_s * 0.28) * s_env * 0.52
            sgl, sgr = pan_gains(-0.55 + 1.10 * sp)
            buf_l[i] += scroll_sig * sgl
            buf_r[i] += scroll_sig * sgr

    # Layer 3a: Radiant pentatonic Guqin/Guzheng glissando (0.60s-2.20s)
    gliss_notes = ["D4", "E4", "F#4", "A4", "B4", "D5", "E5", "A5"]
    gliss_times = [0.60, 0.72, 0.83, 0.94, 1.04, 1.14, 1.24, 1.35]
    for idx, (note, onset) in enumerate(zip(gliss_notes, gliss_times)):
        rem_dur = max(0.9, dur - onset)
        pluck = karplus_strong_guqin(
            NOTES[note],
            duration=rem_dur,
            rng=rng,
            brightness=0.58 + 0.04 * idx,
            decay_factor=0.9978,
            pluck_softness=0.30,
        )
        pan = -0.58 + (1.16 * idx / (len(gliss_notes) - 1))
        gain = 0.23 + 0.018 * idx
        add_mono_to_stereo(buf_l, buf_r, pluck, int(onset * SR), gain=gain, pan=pan)

    # Layer 3b: Warm bronze temple bell harmonic at 1.40s
    bell_partials = [
        (1.0, 0.68, 1.35),
        (2.0, 0.42, 1.95),
        (2.756, 0.24, 2.75),
        (3.0, 0.18, 3.10),
        (4.07, 0.12, 4.20),
        (5.404, 0.07, 5.50),
    ]
    bell_low = fm_bell_tone(NOTES["D3"], duration=1.40, partials=bell_partials, fm_index=0.55, detune_hz=0.55)
    bell_mid = fm_bell_tone(NOTES["D4"], duration=1.40, partials=bell_partials, fm_index=0.45, detune_hz=0.80)
    add_mono_to_stereo(buf_l, buf_r, bell_low, int(1.40 * SR), gain=0.28, pan=-0.06)
    add_mono_to_stereo(buf_l, buf_r, bell_mid, int(1.40 * SR), gain=0.24, pan=0.06)

    buf_l, buf_r = apply_stereo_reverb(buf_l, buf_r, wet=0.24, room=0.82, damp=0.38)
    return soft_limit_and_normalize(buf_l, buf_r, target_peak_db=-1.0, fade_in_ms=10.0, fade_out_ms=90.0)


# ---------------------------------------------------------------------------
# 2. lantern_ignite.mp3 (~1.6s)
# ---------------------------------------------------------------------------
def synth_lantern_ignite() -> tuple[list[float], list[float]]:
    dur = 1.6
    n = int(dur * SR)
    buf_l, buf_r = make_stereo_buffer(n)
    rng = random.Random(202602)
    pink_l = PinkNoise(rng)
    pink_r = PinkNoise(rng)
    svf_l = SVFilter()
    svf_r = SVFilter()
    svf_crackle = SVFilter()

    thump_phase = 0.0
    inv_sr = 1.0 / SR

    # Layer 1: Soft warm flame whoomp (low-pass burst 180Hz -> 90Hz)
    for i in range(n):
        t = i * inv_sr
        if t < 0.62:
            p = t / 0.62
            fc = 180.0 - 90.0 * (p ** 0.85)
            # Soft warm puff attack (~20ms) + smooth round decay
            env = (1.0 - math.exp(-t * 95.0)) * math.exp(-t * 6.8)
            lp_l, _, _ = svf_l.process(pink_l.next(), fc, q=1.35)
            lp_r, _, _ = svf_r.process(pink_r.next(), fc * 1.04, q=1.35)
            buf_l[i] += lp_l * env * 1.45
            buf_r[i] += lp_r * env * 1.45

            # Warm sub-flame bloom (135Hz -> 62Hz)
            f_th = 62.0 + 73.0 * math.exp(-t * 9.0)
            thump_phase += TWO_PI * f_th * inv_sr
            thump_env = (1.0 - math.exp(-t * 70.0)) * math.exp(-t * 7.5)
            thump = math.sin(thump_phase) * thump_env * 0.30
            buf_l[i] += thump
            buf_r[i] += thump

            # Subtle golden ember hiss (warm air ignition)
            _, bp_c, _ = svf_crackle.process(pink_l.next(), 1650.0, q=1.8)
            ember_env = math.exp(-t * 11.0) * (1.0 - math.exp(-t * 120.0))
            buf_l[i] += bp_c * ember_env * 0.16
            buf_r[i] += bp_c * ember_env * 0.16

    # Layer 2: Shimmering jade chime / temple bell triad (D5 + A5 + F#6)
    jade_partials = [
        (1.0, 0.72, 1.85),
        (2.0, 0.34, 2.70),
        (2.756, 0.22, 3.60),
        (4.07, 0.10, 5.10),
    ]
    triad = [
        ("D5", 0.06, 0.34, -0.26, 0.55),
        ("A5", 0.11, 0.29, 0.26, 0.75),
        ("F#6", 0.16, 0.22, 0.00, 1.05),
    ]
    for note, onset, gain, pan, det in triad:
        tone = fm_bell_tone(
            NOTES[note],
            duration=dur - onset,
            partials=jade_partials,
            fm_index=0.42,
            fm_ratio=2.0,
            detune_hz=det,
        )
        add_mono_to_stereo(buf_l, buf_r, tone, int(onset * SR), gain=gain, pan=pan)

    # Layer 3: Delicate sparkling gold-dust high chimes (1.5kHz-4.0kHz pentatonic droplets)
    sparkle_notes = [
        ("F#6", 0.19, -0.52, 0.10),
        ("A6", 0.26, 0.44, 0.11),
        ("D7", 0.33, -0.32, 0.10),
        ("B6", 0.41, 0.58, 0.09),
        ("E7", 0.49, -0.45, 0.085),
        ("F#7", 0.58, 0.36, 0.075),
        ("A7", 0.68, -0.18, 0.065),
        ("D7", 0.79, 0.24, 0.055),
    ]
    sparkle_partials = [
        (1.0, 0.80, 5.2),
        (2.756, 0.22, 9.5),
    ]
    for note, onset, pan, gain in sparkle_notes:
        drop_dur = min(0.68, dur - onset)
        if drop_dur <= 0.12:
            continue
        drop = fm_bell_tone(
            NOTES[note],
            duration=drop_dur,
            partials=sparkle_partials,
            fm_index=0.22,
            fm_ratio=1.5,
            detune_hz=1.4,
        )
        add_mono_to_stereo(buf_l, buf_r, drop, int(onset * SR), gain=gain, pan=pan)

    buf_l, buf_r = apply_stereo_reverb(buf_l, buf_r, wet=0.27, room=0.80, damp=0.32)
    return soft_limit_and_normalize(buf_l, buf_r, target_peak_db=-1.2, fade_in_ms=6.0, fade_out_ms=80.0)


# ---------------------------------------------------------------------------
# 3. camera_swoosh.mp3 (~1.3s)
# ---------------------------------------------------------------------------
def synth_camera_swoosh() -> tuple[list[float], list[float]]:
    dur = 1.3
    n = int(dur * SR)
    buf_l, buf_r = make_stereo_buffer(n)
    rng = random.Random(202603)
    pink_l = PinkNoise(rng)
    pink_r = PinkNoise(rng)
    pink_breath = PinkNoise(rng)

    svf_l = SVFilter()
    svf_r = SVFilter()
    svf_breath = SVFilter()

    flute_phase = 0.0
    inv_sr = 1.0 / SR

    for i in range(n):
        t = i * inv_sr
        # Layer 1: Silky stereo silk-wind swoosh (BP 300Hz -> 1800Hz -> 400Hz)
        # Subtle L/R temporal phase offset for tactile stereo movement
        t_l = t
        t_r = max(0.0, t - 0.022)

        def swoosh_fc(tt: float) -> float:
            peak_t = 0.42
            if tt < peak_t:
                p = tt / peak_t
                return 300.0 + 1500.0 * (0.5 - 0.5 * math.cos(math.pi * p))
            p = min(1.0, (tt - peak_t) / (dur - peak_t))
            return 400.0 + 1400.0 * math.exp(-p * 3.1)

        def swoosh_env(tt: float) -> float:
            if tt <= 0.0 or tt >= 1.22:
                return 0.0
            rise = 1.0 - math.exp(-tt * 7.5)
            fall = math.exp(-max(0.0, tt - 0.34) * 4.2)
            return rise * fall

        _, bp_l, _ = svf_l.process(pink_l.next(), swoosh_fc(t_l), q=1.85)
        _, bp_r, _ = svf_r.process(pink_r.next(), swoosh_fc(t_r) * 1.04, q=1.75)

        e_l = swoosh_env(t_l)
        e_r = swoosh_env(t_r)
        pan_s = -0.38 + 0.76 * min(1.0, t / 0.95)
        gl, gr = pan_gains(pan_s)
        buf_l[i] += (bp_l * e_l * 0.72 + bp_r * e_r * 0.22) * gl * 1.15
        buf_r[i] += (bp_r * e_r * 0.72 + bp_l * e_l * 0.22) * gr * 1.15

        # Layer 2a: Gentle bamboo flute (Xiao) breathy sine overtone swell
        if 0.08 <= t <= 1.10:
            ft = (t - 0.08) / 1.02
            f_env = math.sin(math.pi * ft) ** 1.45
            # Slight expressive pitch lift + gentle vibrato
            vib = 1.0 + 0.0045 * math.sin(TWO_PI * 4.8 * t) * ft
            f_flute = NOTES["A4"] * (0.992 + 0.008 * min(1.0, ft * 2.5)) * vib
            flute_phase += TWO_PI * f_flute * inv_sr
            tone = (
                math.sin(flute_phase) * 0.74
                + math.sin(2.0 * flute_phase) * 0.18
                + math.sin(3.0 * flute_phase) * 0.05
            )
            _, bp_br, _ = svf_breath.process(pink_breath.next(), 1250.0, q=2.4)
            flute_sig = (tone * 0.20 + bp_br * 0.08) * f_env
            buf_l[i] += flute_sig * 0.92
            buf_r[i] += flute_sig * 1.05

    # Layer 2b: Single delicate Guqin harmonic pluck at 0.34s
    onset = 0.34
    guqin_harm = karplus_strong_guqin(
        NOTES["D5"],
        duration=dur - onset,
        rng=rng,
        brightness=0.68,
        decay_factor=0.9978,
        pluck_softness=0.25,
        harmonic_mode=True,
    )
    guqin_overtone = karplus_strong_guqin(
        NOTES["D6"],
        duration=dur - onset,
        rng=rng,
        brightness=0.72,
        decay_factor=0.9965,
        pluck_softness=0.20,
        harmonic_mode=True,
    )
    add_mono_to_stereo(buf_l, buf_r, guqin_harm, int(onset * SR), gain=0.26, pan=0.14)
    add_mono_to_stereo(buf_l, buf_r, guqin_overtone, int(onset * SR), gain=0.10, pan=-0.16)

    buf_l, buf_r = apply_stereo_reverb(buf_l, buf_r, wet=0.25, room=0.78, damp=0.35)
    return soft_limit_and_normalize(buf_l, buf_r, target_peak_db=-1.5, fade_in_ms=8.0, fade_out_ms=70.0)


# ---------------------------------------------------------------------------
# 4. ambient_fuzhou.mp3 (24.0s, seamless loopable)
# ---------------------------------------------------------------------------
def synth_ambient_fuzhou() -> tuple[list[float], list[float]]:
    loop_dur = 24.0
    xfade_dur = 3.0
    tail_dur = 4.0

    n_loop = int(loop_dur * SR)
    n_xfade = int(xfade_dur * SR)
    n_bed = n_loop + n_xfade
    n_guqin_total = n_loop + int(tail_dur * SR)

    rng = random.Random(202604)

    # --- Layer 1: Ultra-gentle stereo Min River water & evening breeze ---
    pink_w_l = PinkNoise(rng)
    pink_w_r = PinkNoise(rng)
    pink_b_l = PinkNoise(rng)
    pink_b_r = PinkNoise(rng)

    svf_w_l = SVFilter()
    svf_w_r = SVFilter()
    svf_b_l = SVFilter()
    svf_b_r = SVFilter()

    bed_l = [0.0] * n_bed
    bed_r = [0.0] * n_bed
    inv_sr = 1.0 / SR

    for i in range(n_bed):
        t = i * inv_sr
        # Integer cycles over 24.0s so LFO phase matches seamlessly at loop seam
        cyc1 = TWO_PI * (t / loop_dur)
        cyc2 = TWO_PI * (2.0 * t / loop_dur)
        cyc3 = TWO_PI * (3.0 * t / loop_dur)

        # Gentle river water cutoff modulation (210Hz - 440Hz)
        fc_wl = 305.0 + 85.0 * math.sin(cyc1) + 38.0 * math.sin(cyc3 + 0.7)
        fc_wr = 315.0 + 85.0 * math.sin(cyc1 + 0.9) + 38.0 * math.sin(cyc3 + 1.8)
        lp_wl, bp_wl, _ = svf_w_l.process(pink_w_l.next(), fc_wl, q=0.95)
        lp_wr, bp_wr, _ = svf_w_r.process(pink_w_r.next(), fc_wr, q=0.95)
        water_l = lp_wl * 0.78 + bp_wl * 0.22
        water_r = lp_wr * 0.78 + bp_wr * 0.22

        # Soft evening breeze drifting gently across stereo
        breeze_swell_l = 0.65 + 0.35 * math.sin(cyc2 + 0.3)
        breeze_swell_r = 0.65 + 0.35 * math.sin(cyc2 + 1.9)
        _, bp_bl, _ = svf_b_l.process(pink_b_l.next(), 860.0 + 240.0 * math.sin(cyc1 + 0.4), q=1.15)
        _, bp_br, _ = svf_b_r.process(pink_b_r.next(), 910.0 + 240.0 * math.sin(cyc1 + 1.5), q=1.15)

        bed_l[i] = water_l * 0.24 + bp_bl * breeze_swell_l * 0.068
        bed_r[i] = water_r * 0.24 + bp_br * breeze_swell_r * 0.068

    # Equal-power crossfade of the extra 3.0s back onto [0..3.0s] for seamless zero-click loop
    loop_l = bed_l[:n_loop]
    loop_r = bed_r[:n_loop]
    for i in range(n_xfade):
        p = i / n_xfade
        g_in = math.sin(0.5 * math.pi * p)
        g_out = math.cos(0.5 * math.pi * p)
        loop_l[i] = loop_l[i] * g_in + bed_l[n_loop + i] * g_out
        loop_r[i] = loop_r[i] * g_in + bed_r[n_loop + i] * g_out

    # --- Layer 2: Sparse, dreamy, meditative Chinese pentatonic Guqin notes ---
    # (note, onset_sec, duration_sec, gain, pan, harmonic_mode)
    guqin_phrase = [
        ("D3", 0.90, 4.6, 0.16, -0.18, False),
        ("A4", 2.45, 3.8, 0.13, 0.32, False),
        ("F#4", 4.60, 3.9, 0.12, -0.35, False),
        ("E4", 6.85, 3.6, 0.11, 0.15, False),
        ("D4", 9.10, 4.4, 0.14, -0.22, False),
        ("D5", 11.40, 3.6, 0.10, 0.42, True),
        ("A3", 13.30, 4.6, 0.15, -0.12, False),
        ("B4", 15.60, 3.6, 0.11, 0.28, False),
        ("A4", 17.85, 3.8, 0.12, -0.34, False),
        ("F#4", 19.95, 3.8, 0.11, 0.22, False),
        ("E4", 21.85, 3.9, 0.10, -0.26, False),
    ]

    gq_l, gq_r = make_stereo_buffer(n_guqin_total)
    for note, onset, note_dur, gain, pan, is_harm in guqin_phrase:
        pluck = karplus_strong_guqin(
            NOTES[note],
            duration=note_dur,
            rng=rng,
            brightness=0.40 if not is_harm else 0.56,
            decay_factor=0.9982,
            pluck_softness=0.58,
            harmonic_mode=is_harm,
        )
        add_mono_to_stereo(gq_l, gq_r, pluck, int(onset * SR), gain=gain, pan=pan)

    # Warm long reverb on Guqin, then wrap the [24s..28s] reverb tail onto [0s..4s]
    gq_l, gq_r = apply_stereo_reverb(gq_l, gq_r, wet=0.38, room=0.86, damp=0.44)
    n_tail = n_guqin_total - n_loop
    for i in range(n_tail):
        gq_l[i] += gq_l[n_loop + i]
        gq_r[i] += gq_r[n_loop + i]

    # Combine bed + wrapped Guqin
    out_l = [loop_l[i] + gq_l[i] for i in range(n_loop)]
    out_r = [loop_r[i] + gq_r[i] for i in range(n_loop)]

    # Remove DC offset cleanly without adding edge fades (preserves 100% seamless loop)
    dc_l = sum(out_l) / n_loop
    dc_r = sum(out_r) / n_loop
    for i in range(n_loop):
        out_l[i] -= dc_l
        out_r[i] -= dc_r

    # Calibrate to gentle, soothing atmospheric level:
    # Target peak around -9.5 dBFS (overall RMS ~-22 dBFS; Guqin floats gently at -18dB to -14dB)
    peak = max(max(abs(v) for v in out_l), max(abs(v) for v in out_r), 1e-9)
    target_peak = 10.0 ** (-9.5 / 20.0)
    scale = target_peak / peak
    for i in range(n_loop):
        out_l[i] *= scale
        out_r[i] *= scale

    return out_l, out_r


def main() -> int:
    ffmpeg_bin = find_ffmpeg()
    print(f"Using ffmpeg: {ffmpeg_bin}")
    print(f"Output directory: {AUDIO_OUT_DIR}")

    jobs = [
        ("intro_whoosh.mp3", synth_intro_whoosh),
        ("lantern_ignite.mp3", synth_lantern_ignite),
        ("camera_swoosh.mp3", synth_camera_swoosh),
        ("ambient_fuzhou.mp3", synth_ambient_fuzhou),
    ]

    for filename, synth_fn in jobs:
        print(f"Synthesizing {filename} ...", flush=True)
        buf_l, buf_r = synth_fn()
        out_path = AUDIO_OUT_DIR / filename
        write_wav_and_encode_mp3(buf_l, buf_r, out_path, ffmpeg_bin)
        size_kb = out_path.stat().st_size / 1024.0
        dur_s = len(buf_l) / SR
        # Compute RMS and Peak in dBFS
        peak = max(max(abs(v) for v in buf_l), max(abs(v) for v in buf_r), 1e-9)
        rms = math.sqrt((sum(v * v for v in buf_l) + sum(v * v for v in buf_r)) / (2 * len(buf_l)) + 1e-12)
        print(
            f"  -> {out_path.name}: {dur_s:.2f}s | {size_kb:.1f} KB | "
            f"peak={20*math.log10(peak):.1f} dBFS | rms={20*math.log10(rms):.1f} dBFS",
            flush=True,
        )

    print("All 4 diorama audio assets generated successfully.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
