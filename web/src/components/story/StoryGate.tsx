// 路由门禁：未解锁的功能渲染「尚未解锁」页（不静默重定向），给出幕号与查看剧情入口。
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStoryStore } from '@/store/useStoryStore';
import { useGameStore } from '@/store/useGameStore';
import { deriveUnlocks } from '@/data/story';
import { LOCKED_HINT, UNLOCK_ACT, UNLOCK_LABEL } from '@/data/storyCopy';
import type { StoryUnlockKey } from '@/types';
import { IconLock } from '@/components/ui/Icons';

export function StoryGate({ unlock, children }: { unlock: StoryUnlockKey; children: ReactNode }) {
  const navigate = useNavigate();
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const mode = useGameStore((s) => s.mode);

  if (mode === 'demo') return <>{children}</>;

  const unlocks = file ? deriveUnlocks(file, progress) : progress?.unlocks ?? [];
  if (unlocks.includes(unlock)) return <>{children}</>;

  const actId = UNLOCK_ACT[unlock];
  const act = file?.acts.find((item) => item.id === actId);

  return (
    <div className="story-gate">
      <div className="story-gate-icon">
        <IconLock size={30} />
      </div>
      <h2 className="story-gate-title">{UNLOCK_LABEL[unlock]}尚未解锁</h2>
      <p className="story-gate-text">
        {LOCKED_HINT[unlock]}
        {act ? `（${act.title}）` : ''}
      </p>
      <div className="story-gate-actions">
        <button
          type="button"
          className="story-btn primary"
          onClick={() => navigate(actId ? `/play/story?act=${actId}` : '/play/story')}
        >
          查看剧情
        </button>
        <button type="button" className="story-btn ghost" onClick={() => navigate('/play/map')}>
          回地图
        </button>
      </div>
    </div>
  );
}
