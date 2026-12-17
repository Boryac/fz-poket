// 故事模式：全屏视觉小说。负责动机与世界感，走到 task 句时把「该做什么」交接给新手模式。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import * as sfx from '@/vendor/openpack/sfx';
import { useStoryStore } from '@/store/useStoryStore';
import {
  actRequiredDone,
  describeGranted,
  firstOpenStep,
  nextAct,
  nextBeatIndex,
  completedSet,
  storyRoute,
  stepById,
} from '@/data/story';
import { chapterExit, chapterSession } from '@/data/chapterAccess';
import { useCinemaStore } from '@/stores/useCinemaStore';
import type { StoryAct, StoryFile, StoryWho } from '@/types';
import { IconArrowLeft } from '@/components/ui/Icons';

const SPEAKER_NAME: Record<StoryWho, string> = {
  rongrong: '榕榕',
  xiaofang: '小坊',
  xiangxiang: '巷巷',
  qiqi: '漆漆',
  yuwan: '鱼丸',
  fufu: '福福',
  caizong: '菜总',
  you: '你',
};

const TYPE_SPEED_MS = 14;
const prefersReduced = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function StoryPage() {
  const [params] = useSearchParams();
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const error = useStoryStore((s) => s.loadError);
  const loaded = useStoryStore((s) => s.loaded);
  const load = useStoryStore((s) => s.load);
  const navigate = useNavigate();
  const session = file && chapterSession(file, progress, params.get('act'));
  const storyReady = useCinemaStore((s) => s.storyReady);
  const storyAct = useCinemaStore((s) => s.storyAct);
  const chapter = session?.act.no;

  if (!loaded) return null;
  if (!file || !session) {
    return (
      <div className="story-page items-center justify-center gap-3" role="alert">
        <span className="story-btn primary">{error || '剧情暂不可用'}</span>
        {error && (
          <button
            className="story-btn primary"
            onClick={() => {
              useStoryStore.setState({ loadError: null, loaded: false });
              void load();
            }}
          >
            重试
          </button>
        )}
        <button className="story-btn primary" onClick={() => navigate('/play/map')}>
          回地图
        </button>
      </div>
    );
  }
  if (params.get('act') !== session.act.id) {
    return <Navigate replace to={'/play/story?act=' + session.act.id + (session.replay ? '&replay=1' : '&resume=1')} />;
  }
  if (!storyReady || storyAct !== chapter) return null;
  return <Reader key={session.act.id} file={file} {...session} />;
}

interface ReaderProps {
  file: StoryFile;
  act: StoryAct;
  replay: boolean;
  start: number;
}

function Reader({ file, act, replay: initialReplay, start }: ReaderProps) {
  // 末句存盘会更新通关状态，当前阅读会话仍保持原模式。
  const [replay] = useState(initialReplay);
  const navigate = useNavigate();
  const progress = useStoryStore((s) => s.progress);
  const completeStep = useStoryStore((s) => s.completeStep);
  const granted = useStoryStore((s) => s.granted);
  const clearGranted = useStoryStore((s) => s.clearGranted);
  const putPointer = useStoryStore((s) => s.putPointer);
  const [beat, setBeat] = useState(start);
  const [revealed, setRevealed] = useState(0);
  const [handoff, setHandoff] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [taskError, setTaskError] = useState(false);
  const [busy, setBusy] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const pending = useRef<number | null>(null);
  const entered = useRef(false);
  const reducedRef = useRef(prefersReduced());
  const currentBeat = act.beats[beat];

  useEffect(() => {
    if (!entered.current && !replay && useStoryStore.getState().progress?.actId !== act.id) {
      entered.current = true;
      void putPointer(act.id, 0);
    }
    let alive = true;
    void sfx.kickAudio().then(() => {
      if (alive) sfx.playStoryMusic(act.no);
    });
    return () => {
      alive = false;
      sfx.silenceMusic(0.2);
    };
  }, [act, replay, putPointer]);

  // 章节横幅显示（保持既有节奏：进入一幕短暂亮起）
  const [chapterShown, setChapterShown] = useState(false);
  useEffect(() => {
    if (!act) return;
    setChapterShown(true);
    const timer = window.setTimeout(() => setChapterShown(false), 2400);
    return () => window.clearTimeout(timer);
  }, [act?.id]);

  const typing = useRef<number | undefined>(undefined);
  // 打字机。
  useEffect(() => {
    if (!currentBeat) return;
    const full = currentBeat.text.length;
    if (reducedRef.current || full === 0) {
      setRevealed(full);
      return;
    }
    setRevealed(0);
    let i = 0;
    const timer = window.setInterval(() => {
      i += 1;
      setRevealed(i);
      if (i >= full) window.clearInterval(timer);
    }, TYPE_SPEED_MS);
    typing.current = timer;
    return () => window.clearInterval(timer);
  }, [currentBeat?.id, currentBeat?.text]);

  // 奖励提示。
  useEffect(() => {
    if (replay || granted.length === 0) return;
    setToast(describeGranted(granted));
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [replay, granted]);

  useEffect(() => {
    if (replay || granted.length === 0) return;
    const timer = window.setTimeout(() => clearGranted(), 2800);
    return () => window.clearTimeout(timer);
  }, [replay, granted, clearGranted]);

  // 只保存最新一句。离开页面或交接任务前提交尚未写出的书签。
  const flush = useCallback(() => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const position = pending.current;
    pending.current = null;
    if (position != null && !replay) void putPointer(act.id, position);
  }, [act.id, replay, putPointer]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const scheduleSave = useCallback(
    (position: number) => {
      if (replay) return;
      pending.current = position;
      if (saveTimer.current === null) saveTimer.current = window.setTimeout(flush, 500);
    },
    [replay, flush],
  );

  const doneSet = useMemo(() => completedSet(progress), [progress]);
  const nextChapter = nextAct(file, act.id);
  const exit = chapterExit(act, nextChapter, replay);
  const done = replay || actRequiredDone(act, doneSet);
  const open = firstOpenStep(act, doneSet);
  const task = currentBeat?.step ? stepById(file, currentBeat.step) : undefined;
  const handoffStep = task && !task.optional && !doneSet.has(task.id) ? task : open;

  const advance = useCallback(() => {
    if (!act || !currentBeat) return;
    if (revealed < currentBeat.text.length) {
      window.clearInterval(typing.current);
      setRevealed(currentBeat.text.length);
      return;
    }
    const next = nextBeatIndex(act, beat);
    if (!replay && ((task && !task.optional && !doneSet.has(task.id)) || (next < 0 && open))) {
      flush();
      setHandoff(true);
      sfx.playStorySfx('seal');
      return;
    }
    if (next < 0) {
      navigate(exit);
      return;
    }
    setBeat(next);
    sfx.playStorySfx('page');
    scheduleSave(next);
  }, [act, beat, currentBeat, revealed, doneSet, scheduleSave, replay, task, open, flush, navigate, exit]);

  const goBack = useCallback(() => {
    if (!act || !currentBeat) return;
    if (revealed < currentBeat.text.length) {
      window.clearInterval(typing.current);
      setRevealed(currentBeat.text.length);
      return;
    }
    if (beat === 0) return;
    setBeat(beat - 1);
    scheduleSave(beat - 1);
    sfx.playStorySfx('page');
  }, [act, currentBeat, revealed, beat, scheduleSave]);

  // 键盘：→/空格/回车推进，← 回退。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (skipOpen) {
        if (event.key === 'Escape') setSkipOpen(false);
        return;
      }
      if (handoff) {
        if (event.key === 'Escape') navigate('/play/map');
        return;
      }
      if (event.key === 'Escape' && replay) {
        navigate(exit);
        return;
      }
      if (event.target instanceof HTMLButtonElement && (event.key === ' ' || event.key === 'Enter')) return;
      if (event.key === 'ArrowRight' || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        advance();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advance, goBack, handoff, skipOpen, navigate, replay, exit]);

  async function navigateStep(step: NonNullable<typeof handoffStep>) {
    if (busy || replay) return;
    const route = storyRoute(step.route);
    if (route !== '/play/story') {
      navigate(route);
      return;
    }
    setBusy(true);
    const ok = await completeStep(step.id);
    setBusy(false);
    setTaskError(!ok);
    if (ok) setHandoff(false);
  }

  function doSkip() {
    setSkipOpen(false);
    if (open && !replay) {
      flush();
      setHandoff(true);
    } else {
      navigate(exit);
    }
  }

  const text = currentBeat?.text ?? '';

  return (
    <div className="story-page" onClick={handoff ? undefined : advance}>
      <div className="story-veil" />

      <div className="story-topbar" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="story-btn ghost small" onClick={() => navigate('/play/map')}>
          <IconArrowLeft size={15} /> 回地图
        </button>
        {replay && <span className="story-replay">回看 · 第{act.no}幕</span>}
        <button type="button" className="story-btn ghost small" onClick={() => navigate('/play/hub?chapter=' + act.no)}>
          {replay ? '退出回看' : '走马灯选章'}
        </button>
        {!replay && (
          <button type="button" className="story-btn ghost small" onClick={() => setSkipOpen(true)}>
            跳过本幕
          </button>
        )}
      </div>

      <div className="story-stage" aria-hidden="true">
        {currentBeat?.kind === 'say' && currentBeat.who && currentBeat.who !== 'you' && (
          <img
            className="story-char show"
            alt=""
            draggable={false}
            src={`/assets/story/char/${currentBeat.who}-${currentBeat.mood ?? 'idle'}.webp`}
          />
        )}
        <div className={`story-chapter ${chapterShown ? 'show' : ''}`}>
          <img src="/assets/story/props/chapter-banner.webp" alt="" draggable={false} />
          <div className="story-chapter-text">{act.title}</div>
        </div>
      </div>

      {handoff && handoffStep ? (
        <div className="story-handoff" onClick={(event) => event.stopPropagation()}>
          <div className="story-handoff-kicker">{act.title} · 该做什么</div>
          <div className="story-handoff-title">{handoffStep.title}</div>
          <div className="story-handoff-hint">{handoffStep.hint}</div>
          {taskError && <p role="alert">任务未完成，请重试</p>}
          <div className="story-handoff-actions">
            <button
              type="button"
              className="story-btn primary"
              disabled={busy}
              onClick={() => void navigateStep(handoffStep)}
            >
              {busy ? '正在确认…' : '去完成'}
            </button>
            <button type="button" className="story-btn ghost" onClick={() => navigate('/play/map')}>
              回地图
            </button>
          </div>
        </div>
      ) : currentBeat ? (
        <div className="story-box">
          {currentBeat.kind === 'say' ? (
            <span className="story-name">{SPEAKER_NAME[currentBeat.who as StoryWho]}</span>
          ) : (
            <span className="story-name narrator">旁白</span>
          )}
          <div className="story-text">
            {text.slice(0, revealed)}
            {revealed < text.length && <span className="story-caret" />}
          </div>
          <div className="story-hint">
            {revealed < text.length ? '轻点补完' : nextBeatIndex(act, beat) < 0 && done ? '本幕已结束' : '轻点继续'}
          </div>
          {revealed >= text.length && nextBeatIndex(act, beat) < 0 && done && (
            <div className="mt-3 flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="story-btn primary" onClick={() => navigate(exit)}>
                {replay
                  ? '回看结束 · 返回走马灯'
                  : nextChapter
                    ? '选下一幕 · ' + nextChapter.title
                    : '全篇完结 · 返回走马灯'}
              </button>
            </div>
          )}
        </div>
      ) : null}

      {toast && (
        <div className="absolute inset-x-0 top-[calc(64px+env(safe-area-inset-top))] z-10 flex justify-center px-6">
          <div className="rounded-full bg-[var(--ink-900)] px-4 py-2 text-[12px] font-semibold text-white shadow-[var(--shadow-float)]">
            {toast}
          </div>
        </div>
      )}

      {skipOpen && (
        <div className="story-skip-confirm" onClick={() => setSkipOpen(false)}>
          <div className="story-skip-panel" onClick={(event) => event.stopPropagation()}>
            <h3>跳过本幕？</h3>
            <p>{open ? '将前往本幕未完成的必做任务。' : '将返回走马灯选章。'}</p>
            <div className="story-skip-actions">
              <button type="button" className="story-btn ghost" onClick={() => setSkipOpen(false)}>
                继续看
              </button>
              <button type="button" className="story-btn primary" onClick={() => void doSkip()}>
                跳过
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 剧情全局跳过（设置页用）：标记跳过并回到地图。 */
export async function skipStoryAndLeave(): Promise<void> {
  await useStoryStore.getState().skip();
}
