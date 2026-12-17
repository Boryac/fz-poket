// 新手教练：真实页面上的弱引导。气泡不阻挡、不遮罩、不锁滚动，只在当前任务线出现。
// 任务完成后由各动作点调用 completeStep，教练自动换到下一条。
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useStoryStore } from '@/store/useStoryStore';
import { useGameStore } from '@/store/useGameStore';
import { storyLanding } from '@/data/onboarding';
import { chapterSession } from '@/data/chapterAccess';
import { actById, actRequiredDone, completedSet, currentTask, glowAnchorFor, optionalSteps, storyRoute } from '@/data/story';
import { FULLSCREEN_PREFIXES } from '@/components/ui/nav';
import { IconArrowRight, IconClose } from '@/components/ui/Icons';
import { useCoachDisabled } from '@/game/coach';
import { useStoryGlow } from './useStoryGlow';

const SNOOZE_KEY = 'fz-coach';
const SNOOZE_MS = 30 * 60 * 1000;

function readSnooze(): number {
  try {
    return Number(window.localStorage.getItem(SNOOZE_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

function writeSnooze(at: number): void {
  try {
    window.localStorage.setItem(SNOOZE_KEY, String(at));
  } catch {
    /* 隐私模式下忽略 */
  }
}

export function StoryCoach() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const mode = useGameStore((s) => s.mode);
  const coachOff = useCoachDisabled();
  const [snoozedAt, setSnoozedAt] = useState(readSnooze);

  const fullscreen = FULLSCREEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const active = !coachOff && !fullscreen && mode !== 'demo' && file !== null && progress !== null && !progress.skipped;

  const task = active && file && progress ? currentTask(file, progress) : null;
  const act = active && file && progress?.actId ? actById(file, progress.actId) ?? null : null;
  const done = completedSet(progress);
  const optional = act ? optionalSteps(act, done) : [];

  // 任务所在页面的元素外发光（剧本 anchor 是场景点位，这里按路由落到真实元素）。
  useStoryGlow(task ? glowAnchorFor(storyRoute(task.step.route)) : undefined);

  const snooze = useCallback(() => {
    const at = Date.now();
    writeSnooze(at);
    setSnoozedAt(at);
  }, []);

  // 回到任务所在页时取消「稍后」，让教练重新出现。
  useEffect(() => {
    if (!task) return;
    if (pathname === storyRoute(task.step.route)) {
      try {
        window.localStorage.removeItem(SNOOZE_KEY);
      } catch {
        /* ignore */
      }
      setSnoozedAt(0);
    }
  }, [pathname, task]);

  if (!active) return null;
  if (snoozedAt && Date.now() - snoozedAt < SNOOZE_MS) return null;
  if (!act || !file || !progress) return null;

  // 本幕必做已完成：引导继续剧情（进下一幕）。
  if (!task) {
    if (!actRequiredDone(act, done)) return null;
    const session = chapterSession(file, progress, null);
    if (!session) return null;
    const target = session.act;
    return (
      <div className="story-coach">
        <div className="story-coach-inner">
          <div className="story-coach-main">
            <div className="story-coach-eyebrow">{act.title}</div>
            <div className="story-coach-title">本幕任务已完成</div>
            <div className="story-coach-hint">{session.replay ? '这一幕讲完了，可以再看看' : target.id === act.id ? '继续阅读剩下的故事' : `下一幕：${target.title}`}</div>
          </div>
          <div className="story-coach-actions">
            <button
              type="button"
              className="story-btn primary"
              onClick={() => navigate(storyLanding(file, progress))}
            >
              继续剧情
            </button>
            <button type="button" className="story-btn ghost" onClick={snooze}>
              稍后
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="story-coach">
      <div className="story-coach-inner">
        <div className="story-coach-main">
          <div className="story-coach-eyebrow">{act.title}</div>
          <div className="story-coach-title">{task.step.title}</div>
          <div className="story-coach-hint">{task.step.hint}</div>
          {optional.length > 0 && (
            <div className="story-coach-hint" style={{ color: 'var(--ink-300)' }}>
              {optional[0].title}（支线，随时可做）
            </div>
          )}
        </div>
        <div className="story-coach-actions">
          <button
            type="button"
            className="story-btn primary"
            onClick={() => navigate(storyRoute(task.step.route))}
          >
            去完成 <IconArrowRight size={14} />
          </button>
          <button type="button" className="story-btn ghost" onClick={snooze} aria-label="稍后提醒">
            <IconClose size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
