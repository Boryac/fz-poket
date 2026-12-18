import type { StoryAct, StoryFile, StoryProgress } from '@/types';
import { actRequiredDone, completedSet } from './story';

/** 完成必做任务即可开下一幕，尚未读完的收尾对白仍可续读。 */
export function chapterAccess(file: StoryFile | null, progress: StoryProgress | null) {
  const unlocked: number[] = [];
  const completed: number[] = [];
  const done = completedSet(progress);
  let current = 0;
  for (const act of file?.acts ?? []) {
    unlocked.push(act.no);
    if (!progress?.skipped && !actRequiredDone(act, done)) {
      current ||= act.no;
      break;
    }
    const unfinished = progress?.actId === act.id && progress.beat > 0 && progress.beat < act.beats.length - 1;
    if (!progress?.skipped && unfinished) current = act.no;
    else completed.push(act.no);
  }
  // A server-granted chapter range does not complete tasks or advance the reading position.
  const limit = file?.acts.findIndex((act) => act.id === progress?.maxActId) ?? -1;
  for (const act of file?.acts.slice(unlocked.length, limit + 1) ?? []) unlocked.push(act.no);
  return { unlocked, completed, current: current || unlocked.at(-1) || 1 };
}

export function chapterSession(file: StoryFile, progress: StoryProgress | null, requested: string | null) {
  const access = chapterAccess(file, progress);
  const act =
    file.acts.find((a) => a.id === requested && access.unlocked.includes(a.no)) ??
    file.acts.find((a) => a.no === access.current);
  if (!act) return null;
  const done = completedSet(progress);
  const preview = file.acts.some((prior) => prior.no < act.no && !actRequiredDone(prior, done));
  const replay = access.completed.includes(act.no) || preview;
  const start =
    !replay && progress?.actId === act.id ? Math.min(Math.max(progress.beat, 0), Math.max(0, act.beats.length - 1)) : 0;
  return { act, replay, start };
}

export function chapterExit(act: StoryAct, next: StoryAct | undefined, replay: boolean) {
  return '/play/hub?chapter=' + (replay ? act.no : (next?.no ?? act.no));
}
