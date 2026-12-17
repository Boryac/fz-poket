import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACT_PRESETS,
  LANDMARK_META,
  useDioramaStore,
  type ActNumber,
} from '@/stores/useDioramaStore';
import {
  fadeOutAmbient,
  playSfx,
  setMuted as setAudioMuted,
  startAmbient,
  unlockAudio,
} from '@/lib/dioramaAudio';

describe('useDioramaStore', () => {
  beforeEach(() => {
    useDioramaStore.setState({
      mode: 'background',
      activeAct: 1,
      unlockedActs: [1],
      hoveredLandmark: null,
      transitionPulse: 0,
      introPlaying: false,
      introSeen: false,
      quality: 'high',
      muted: false,
      focusTarget: null,
      introRequestSeq: 0,
    });
  });

  it('defines presets for all 5 acts with expected lighting & fog characteristics', () => {
    const acts: ActNumber[] = [1, 2, 3, 4, 5];
    for (const act of acts) {
      const preset = ACT_PRESETS[act];
      expect(preset).toBeDefined();
      expect(preset.position).toHaveLength(3);
      expect(preset.target).toHaveLength(3);
      expect(preset.sunPos).toHaveLength(3);
      expect(preset.fov).toBeGreaterThan(30);
      expect(preset.sunIntensity).toBeGreaterThan(0);
      expect(preset.ambientIntensity).toBeGreaterThan(0);
      expect(preset.fogDensity).toBeGreaterThan(0);
      expect(preset.waterTint).toMatch(/^#/);
    }
    // Act 4 (清晨冷青浓雾) has noticeably higher fog density than Act 2 (上午高角度明朗日光)
    expect(ACT_PRESETS[4].fogDensity).toBeGreaterThan(ACT_PRESETS[2].fogDensity * 2);
  });

  it('defines 5 landmarks within diorama radius ~4.5 with expected routes and models', () => {
    expect(LANDMARK_META).toHaveLength(5);
    const expected = [
      { id: 'act1', act: 1, modelUrl: '/models/act1_paifang.glb', route: '/play/packs' },
      { id: 'act2', act: 2, modelUrl: '/models/act2_bridge.glb', route: '/play/shop' },
      { id: 'act3', act: 3, modelUrl: '/models/act3_villa.glb', route: '/play/map' },
      { id: 'act4', act: 4, modelUrl: '/models/act4_wuta.glb', route: '/play/battle' },
      { id: 'act5', act: 5, modelUrl: '/models/act5_shop.glb', route: '/play/growth' },
    ];

    LANDMARK_META.forEach((lm, idx) => {
      expect(lm.id).toBe(expected[idx].id);
      expect(lm.act).toBe(expected[idx].act);
      expect(lm.modelUrl).toBe(expected[idx].modelUrl);
      expect(lm.route).toBe(expected[idx].route);
      const radiusXZ = Math.hypot(lm.position[0], lm.position[2]);
      expect(radiusXZ).toBeLessThanOrEqual(4.5);
    });
  });

  it('handles mode, act unlocking, intro sequence, quality, mute, and focusTarget actions', () => {
    const store = useDioramaStore.getState();

    store.setMode('hub');
    expect(useDioramaStore.getState().mode).toBe('hub');

    store.setActiveAct(3);
    expect(useDioramaStore.getState().activeAct).toBe(3);

    store.unlockAct(3);
    store.unlockAct(3);
    expect(useDioramaStore.getState().unlockedActs).toEqual([1, 3]);

    store.setUnlockedActs([5, 2, 2, 1]);
    expect(useDioramaStore.getState().unlockedActs).toEqual([1, 2, 5]);

    store.setHoveredLandmark('act2');
    expect(useDioramaStore.getState().hoveredLandmark).toBe('act2');

    store.triggerTransitionPulse();
    expect(useDioramaStore.getState().transitionPulse).toBe(1);

    store.requestIntroSequence();
    expect(useDioramaStore.getState().introPlaying).toBe(true);
    expect(useDioramaStore.getState().introRequestSeq).toBe(1);

    store.finishIntroSequence();
    expect(useDioramaStore.getState().introPlaying).toBe(false);
    expect(useDioramaStore.getState().introSeen).toBe(true);
    expect(useDioramaStore.getState().mode).toBe('story');

    store.requestIntroSequence();
    store.skipIntroToHub();
    expect(useDioramaStore.getState().introPlaying).toBe(false);
    expect(useDioramaStore.getState().introSeen).toBe(true);
    expect(useDioramaStore.getState().mode).toBe('hub');

    store.setQuality('medium');
    expect(useDioramaStore.getState().quality).toBe('medium');

    store.setMuted(true);
    expect(useDioramaStore.getState().muted).toBe(true);

    const focus = { position: [1, 2, 3] as [number, number, number], target: [0, 0, 0] as [number, number, number] };
    store.setFocusTarget(focus);
    expect(useDioramaStore.getState().focusTarget).toEqual(focus);
  });
});

describe('dioramaAudio fail-safe behavior in jsdom', () => {
  it('never throws when AudioContext and HTMLAudioElement are unavailable or reject', () => {
    expect(() => unlockAudio()).not.toThrow();
    expect(() => playSfx('intro_whoosh')).not.toThrow();
    expect(() => playSfx('lantern_ignite')).not.toThrow();
    expect(() => playSfx('camera_swoosh')).not.toThrow();
    expect(() => startAmbient()).not.toThrow();
    expect(() => setAudioMuted(true)).not.toThrow();
    expect(() => setAudioMuted(false)).not.toThrow();
    expect(() => fadeOutAmbient()).not.toThrow();
  });

  it('uses WebAudio fallback safely when AudioContext is mocked and Audio rejects', () => {
    const start = vi.fn();
    const stop = vi.fn();
    const connect = vi.fn();
    const setValueAtTime = vi.fn();
    const linearRampToValueAtTime = vi.fn();
    const exponentialRampToValueAtTime = vi.fn();
    const cancelScheduledValues = vi.fn();

    class MockAudioContext {
      currentTime = 0;
      state = 'running';
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      createOscillator = vi.fn(() => ({
        type: 'sine',
        frequency: { setValueAtTime, exponentialRampToValueAtTime },
        connect,
        start,
        stop,
      }));
      createGain = vi.fn(() => ({
        gain: {
          value: 0.03,
          setValueAtTime,
          linearRampToValueAtTime,
          exponentialRampToValueAtTime,
          cancelScheduledValues,
        },
        connect,
      }));
    }

    vi.stubGlobal('AudioContext', MockAudioContext);
    vi.stubGlobal(
      'Audio',
      class {
        volume = 1;
        loop = false;
        muted = false;
        currentTime = 0;
        addEventListener = vi.fn();
        pause = vi.fn();
        play = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
      },
    );

    expect(() => {
      unlockAudio();
      playSfx('intro_whoosh');
      playSfx('lantern_ignite');
      playSfx('camera_swoosh');
      startAmbient();
      setAudioMuted(true);
      setAudioMuted(false);
      fadeOutAmbient();
    }).not.toThrow();

    vi.unstubAllGlobals();
  });
});
