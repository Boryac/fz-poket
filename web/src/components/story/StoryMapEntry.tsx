// 地图上的剧情入口：MapSheet 里的幕横幅 + 地图 chrome 的「卷」按钮。
import { Link } from 'react-router-dom';
import { useStoryStore } from '@/store/useStoryStore';
import { useGameStore } from '@/store/useGameStore';
import { currentTask } from '@/data/story';
import { storyLanding } from '@/data/onboarding';
import { chapterSession } from '@/data/chapterAccess';
import { IconArrowRight } from '@/components/ui/Icons';

/** MapSheet 内、PlaceCard 上方的幕横幅：当前幕与下一个目标。 */
export function StoryMapBanner() {
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const mode = useGameStore((s) => s.mode);

  if (mode === 'demo' || !file || !progress || progress.skipped) return null;
  const session = chapterSession(file, progress, null);
  if (!session) return null;
  const { act, replay } = session;
  const task = currentTask(file, progress);
  const next = progress.actId && progress.actId !== act.id;

  return (
    <Link
      to={storyLanding(file, progress)}
      className="mb-4 flex items-center justify-between gap-3 rounded-[18px] border border-[var(--line-200)] bg-[var(--surface-0)] p-3.5"
    >
      <div className="min-w-0">
        <div className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--gold)' }}>
          STORY · 剧情
        </div>
        <div className="mt-0.5 truncate text-[13px] font-black">{act.title}</div>
        {task ? (
          <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--ink-500)' }}>
            下一步 · {task.step.title}
          </div>
        ) : next ? (
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-500)' }}>
            上一章已完成 · 点击进入下一章
          </div>
        ) : (
          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-500)' }}>
            {replay ? '全部剧情已通关，可回看' : '继续阅读本幕'}
          </div>
        )}
      </div>
      <span className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--ink-900)] px-3 py-2 text-[11px] font-bold text-white">
        {replay ? '回看' : next ? '下一章' : '继续'} <IconArrowRight size={12} />
      </span>
    </Link>
  );
}

/** 地图 chrome 上的「卷」按钮：常驻剧情入口。 */
export function StoryMapButton() {
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const mode = useGameStore((s) => s.mode);

  if (mode === 'demo' || !file || !progress || progress.skipped) return null;

  return (
    <Link
      to={storyLanding(file, progress)}
      aria-label="剧情"
      className="flex h-11 w-11 items-center justify-center rounded-full border border-white/70 bg-white/95 shadow-[0_6px_18px_rgba(0,0,0,0.14)] backdrop-blur"
    >
      <span className="font-display text-[15px] font-black" style={{ color: 'var(--gold)' }}>
        卷
      </span>
    </Link>
  );
}
