// 故事模式：全屏视觉小说。负责动机与世界感，走到 task 句时把「该做什么」交接给新手模式。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as sfx from '@/vendor/openpack/sfx';
import { useStoryStore } from '@/store/useStoryStore';
import { LANDMARK_META, useDioramaStore, type ActNumber } from '@/stores/useDioramaStore';
import { actBackground, actById, actRequiredDone, describeGranted, firstOpenStep, nextAct, nextBeatIndex, completedSet, storyRoute, stepById } from '@/data/story';
import type { StoryAct, StoryMood, StoryWho } from '@/types';
import { IconArrowLeft } from '@/components/ui/Icons';

const CHAR_BASE = '/assets/story/char';
const CHAPTER_BANNER = '/assets/story/props/chapter-banner.webp';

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

type Mood = StoryMood;

/** 剧本 say beat 应显式带 mood；旧内容缺失时按文案特征兜底。 */
function moodFor(text: string): Mood {
  if (text.includes('？') || text.includes('?')) return 'surprised';
  if (/[哈呵嘻哼]/.test(text)) return 'smug';
  return 'idle';
}

function charArt(who: StoryWho, mood: Mood): string {
  if (who === 'you') return `${CHAR_BASE}/you-front-${mood === 'idle' ? 'neutral' : mood}.webp`;
  return `${CHAR_BASE}/${who}-${mood}.webp`;
}

const TYPE_SPEED_MS = 14;
const prefersReduced = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function StoryPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const granted = useStoryStore((s) => s.granted);
  const clearGranted = useStoryStore((s) => s.clearGranted);
  const putPointer = useStoryStore((s) => s.putPointer);
  const loadError = useStoryStore((s) => s.loadError);

  const requestedAct = searchParams.get('act');
  const act = useMemo<StoryAct | null>(() => {
    if (!file) return null;
    const id = requestedAct && file.acts.some((item) => item.id === requestedAct) ? requestedAct : progress?.actId || file.acts[0]?.id;
    return id ? actById(file, id) ?? null : null;
  }, [file, requestedAct, progress?.actId]);

  const [beat, setBeat] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [handoff, setHandoff] = useState(false);
  const [chapterShown, setChapterShown] = useState(false);
  const [skipOpen, setSkipOpen] = useState(false);
  const [scrollExpanded, setScrollExpanded] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const setActiveAct = useDioramaStore((s) => s.setActiveAct);
  const unlockAct = useDioramaStore((s) => s.unlockAct);
  const triggerTransitionPulse = useDioramaStore((s) => s.triggerTransitionPulse);
  const setFocusTarget = useDioramaStore((s) => s.setFocusTarget);

  // 门禁回访带 resume=1：从上次读到的句子继续，不把整幕对白重播一遍。
  const resume = searchParams.get('resume') === '1';
  const progressRef = useRef(progress);
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  const enteredActRef = useRef<string>('');
  const saveTimer = useRef<number | null>(null);
  const navPulseTimerRef = useRef<number | null>(null);
  const reducedRef = useRef(prefersReduced());

  const currentBeat = act?.beats[beat] ?? null;

  // 进入一幕：归位句号、播该幕 BGM、发入场奖励、亮章节条。
  useEffect(() => {
    if (!act) return;
    if (enteredActRef.current === act.id) return;
    enteredActRef.current = act.id;
    const saved = progressRef.current;
    const sameAct = saved?.actId === act.id;
    const start =
      resume && sameAct
        ? Math.min(Math.max(0, saved?.beat ?? 0), Math.max(0, act.beats.length - 1))
        : 0;
    setBeat(start);
    setRevealed(0);
    setHandoff(false);
    setChapterShown(true);
    // 只有真正进入新幕才改写阅读位置；回看同一幕或 resume 时不覆盖。
    if (!sameAct) void putPointer(act.id, 0);
    void sfx.kickAudio().then(() => sfx.playStoryMusic(act.no));
    const timer = window.setTimeout(() => setChapterShown(false), 1700);
    return () => window.clearTimeout(timer);
  }, [act, resume, putPointer]);

  // 同步当前幕到 3D 箱庭：切换光影机位并解锁对应地标。
  useEffect(() => {
    if (!act) return;
    const actNo = Math.min(5, Math.max(1, act.no)) as ActNumber;
    setActiveAct(actNo);
    unlockAct(actNo);
  }, [act?.no, setActiveAct, unlockAct]);

  // 离场停 BGM，并清理跳转计时器。
  useEffect(() => {
    return () => {
      sfx.silenceMusic(0.2);
      if (navPulseTimerRef.current != null) {
        window.clearTimeout(navPulseTimerRef.current);
      }
    };
  }, []);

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
    return () => window.clearInterval(timer);
  }, [currentBeat?.id, currentBeat?.text]);

  // 奖励提示。
  useEffect(() => {
    if (granted.length === 0) return;
    setToast(describeGranted(granted));
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [granted]);

  useEffect(() => {
    if (granted.length === 0) return;
    const timer = window.setTimeout(() => clearGranted(), 2800);
    return () => window.clearTimeout(timer);
  }, [granted, clearGranted]);

  // 保存阅读位置（去抖）。
  const scheduleSave = useCallback(
    (nextBeat: number) => {
      if (!act || saveTimer.current != null) return;
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = null;
        void putPointer(act.id, nextBeat);
      }, 500);
    },
    [act, putPointer],
  );

  useEffect(() => {
    if (saveTimer.current != null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
  }, [act?.id]);

  useEffect(() => () => {
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
  }, []);

  const doneSet = useMemo(() => completedSet(progress), [progress]);
  const nextChapter = useMemo(() => (file && act ? nextAct(file, act.id) : undefined), [file, act]);
  const unlockedActs = useMemo(() => {
    if (!file) return [];
    if (progress?.skipped) return file.acts;
    const out: typeof file.acts = [];
    for (const item of file.acts) {
      out.push(item);
      if (!actRequiredDone(item, doneSet)) break;
    }
    return out;
  }, [file, progress?.skipped, doneSet]);

  const advance = useCallback(() => {
    if (!act || !currentBeat) return;
    if (currentBeat.kind === 'task' && (!currentBeat.step || !doneSet.has(currentBeat.step))) {
      setHandoff(true);
      sfx.playStorySfx('seal');
      return;
    }
    if (revealed < currentBeat.text.length) {
      setRevealed(currentBeat.text.length);
      return;
    }
    const next = nextBeatIndex(act, beat);
    if (next < 0) {
      // 本幕对白结束：若还有未完成的必做步骤，交给它；否则停留在本幕末句展示下一章入口。
      const open = firstOpenStep(act, doneSet);
      if (open) {
        setHandoff(true);
        sfx.playStorySfx('seal');
      }
      return;
    }
    setBeat(next);
    sfx.playStorySfx('page');
    scheduleSave(next);
  }, [act, beat, currentBeat, revealed, doneSet, scheduleSave]);

  const goBack = useCallback(() => {
    if (!act || !currentBeat) return;
    if (revealed < currentBeat.text.length) {
      setRevealed(currentBeat.text.length);
      return;
    }
    if (beat === 0) return;
    setBeat(beat - 1);
    sfx.playStorySfx('page');
  }, [act, beat, currentBeat, revealed]);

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
  }, [advance, goBack, handoff, skipOpen, navigate]);

  const handoffStep = useMemo(() => {
    if (!act || !currentBeat?.step) return null;
    return stepById(file ?? { version: '', acts: [] }, currentBeat.step) ?? null;
  }, [act, currentBeat?.step, file]);

  const navigateStep = useCallback(
    (step: { title?: string; route?: string }) => {
      const targetRoute = storyRoute(step.route);
      const isPulseStep =
        step.title === '开第一包' ||
        step.title === '砚上对弈' ||
        step.route === '/pack/open' ||
        step.route === '/battle';
      if (!isPulseStep) {
        navigate(targetRoute);
        return;
      }
      if (navPulseTimerRef.current != null) return;
      triggerTransitionPulse();
      const lm =
        LANDMARK_META.find((item) => item.route === targetRoute) ??
        (act ? LANDMARK_META.find((item) => item.act === act.no) : undefined);
      if (lm) {
        setFocusTarget({ position: lm.focusPos, target: lm.focusTarget });
      }
      navPulseTimerRef.current = window.setTimeout(() => {
        navPulseTimerRef.current = null;
        navigate(targetRoute);
      }, 450);
    },
    [act, navigate, setFocusTarget, triggerTransitionPulse],
  );

  const doSkip = useCallback(async () => {
    setSkipOpen(false);
    if (!act) return;
    const open = firstOpenStep(act, completedSet(progress));
    if (open) {
      navigateStep(open);
      return;
    }
    // 本幕必做已完成：进下一幕，没有下一幕就回地图。
    const index = (file?.acts ?? []).findIndex((item) => item.id === act.id);
    const next = file?.acts[index + 1];
    if (next) {
      setSearchParams({ act: next.id }, { replace: true });
    } else {
      navigate('/play/map');
    }
  }, [act, file, progress, navigate, navigateStep, setSearchParams]);

  if (!file) {
    return (
      <div className="story-page flex items-center justify-center text-[13px]" style={{ color: 'var(--ink-300)' }}>
        剧情载入中…
      </div>
    );
  }

  if (!act) {
    return (
      <div className="story-page flex items-center justify-center text-[13px]" style={{ color: 'var(--ink-300)' }}>
        这一幕还没有准备好
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="story-page flex items-center justify-center px-6 text-center text-[13px]" style={{ color: 'var(--ink-300)' }}>
        {loadError}
        <button type="button" className="story-btn ghost small mt-4" onClick={() => navigate('/play/map')}>
          回地图
        </button>
      </div>
    );
  }

  const portrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
  const showChar = currentBeat?.kind === 'say' && currentBeat.who;
  const text = currentBeat?.text ?? '';
  const mood = currentBeat?.mood ?? moodFor(text);
  const charSrc = showChar ? charArt(currentBeat.who as StoryWho, mood) : null;

  return (
    <div className="story-page" onClick={handoff ? undefined : advance}>
      <div className="story-veil" />

      <div className="story-topbar" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="story-btn ghost small" onClick={() => navigate('/play/map')}>
          <IconArrowLeft size={15} /> 回地图
        </button>
        {unlockedActs.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto px-1">
            {unlockedActs.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setHandoff(false);
                  setSearchParams({ act: item.id }, { replace: true });
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  item.id === act.id
                    ? 'bg-white text-[var(--ink-900)]'
                    : 'bg-white/20 text-white/90 hover:bg-white/30'
                }`}
              >
                第{idx + 1}章
              </button>
            ))}
          </div>
        )}
        <button type="button" className="story-btn ghost small" onClick={() => setSkipOpen(true)}>
          跳过本幕
        </button>
      </div>

      {/* 场景区：可折叠画卷插画 / 章节卷轴 / 立绘；中上部 65% 留给 3D 箱庭 */}
      <div className="story-stage">
        <div className="story-scroll-card" onClick={(event) => event.stopPropagation()}>
          <button
            type="button"
            className="story-scroll-toggle"
            onClick={() => setScrollExpanded((v) => !v)}
            aria-expanded={scrollExpanded}
          >
            {scrollExpanded ? '收起画卷插画' : '画卷插画'}
          </button>
          {scrollExpanded && (
            <div className="story-scroll-frame">
              <img src={actBackground(act, portrait)} alt={act.title} draggable={false} />
              <div className="story-scroll-caption">{act.title}</div>
            </div>
          )}
        </div>

        {chapterShown && (
          <div className="story-chapter show">
            <img src={CHAPTER_BANNER} alt="" draggable={false} />
            <div className="story-chapter-text">{act.title}</div>
          </div>
        )}

        {charSrc && (
          <img
            className={`story-char ${showChar ? 'show' : ''}`}
            src={charSrc}
            alt={currentBeat?.who ?? ''}
            draggable={false}
          />
        )}
      </div>

      {handoff && handoffStep ? (
        <div className="story-handoff" onClick={(event) => event.stopPropagation()}>
          <div className="story-handoff-kicker">{act.title} · 该做什么</div>
          <div className="story-handoff-title">{handoffStep.title}</div>
          <div className="story-handoff-hint">{handoffStep.hint}</div>
          <div className="story-handoff-actions">
            <button
              type="button"
              className="story-btn primary"
              onClick={() => navigateStep(handoffStep)}
            >
              去完成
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
            {revealed < text.length
              ? '轻点补完'
              : nextBeatIndex(act, beat) < 0 && actRequiredDone(act, doneSet)
                ? '本幕已结束'
                : '轻点继续'}
          </div>
          {revealed >= text.length && nextBeatIndex(act, beat) < 0 && actRequiredDone(act, doneSet) && (
            <div className="mt-3 flex flex-wrap justify-end gap-2" onClick={(e) => e.stopPropagation()}>
              {nextChapter ? (
                <button
                  type="button"
                  className="story-btn primary"
                  onClick={() => {
                    setHandoff(false);
                    setSearchParams({ act: nextChapter.id }, { replace: true });
                  }}
                >
                  进入下一章 · {nextChapter.title}
                </button>
              ) : (
                <button
                  type="button"
                  className="story-btn primary"
                  onClick={() => navigate('/play/map')}
                >
                  全篇完结 · 返回地图
                </button>
              )}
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
            <p>
              将直接交给本幕的第一个任务，本幕的入场奖励不会重复发放。
            </p>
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
