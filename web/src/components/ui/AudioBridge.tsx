import { useEffect } from 'react';
import { useGameStore } from '@/store/useGameStore';
import * as sfx from '@/vendor/openpack/sfx';
import { setQuietMuted } from '@/audio/quiet';

/** Keeps the two audio backends in sync with the persisted sound preference. */
export function AudioBridge() {
  const soundEnabled = useGameStore((s) => s.soundEnabled);

  useEffect(() => {
    sfx.setMute(!soundEnabled);
    setQuietMuted(!soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    const unlock = () => {
      void sfx.kickAudio();
    };
    document.addEventListener('pointerdown', unlock, { once: true });
    return () => document.removeEventListener('pointerdown', unlock);
  }, []);

  return null;
}
