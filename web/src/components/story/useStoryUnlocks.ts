// 解锁集合的 React 侧读取：demo 模式全开，其余以服务端进度推导。
import { useMemo } from 'react';
import { useStoryStore } from '@/store/useStoryStore';
import { useGameStore } from '@/store/useGameStore';
import { deriveUnlocks } from '@/data/story';
import type { StoryUnlockKey } from '@/types';

const ALL_UNLOCKS: StoryUnlockKey[] = ['open', 'collection', 'shop', 'exchange', 'battle', 'growth'];

export function useStoryUnlocks(): StoryUnlockKey[] {
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const mode = useGameStore((s) => s.mode);
  return useMemo(() => {
    if (mode === 'demo') return ALL_UNLOCKS;
    return file ? deriveUnlocks(file, progress) : progress?.unlocks ?? [];
  }, [file, progress, mode]);
}
