import { describe, expect, it } from 'vitest';
import { chapterAccess, chapterExit, chapterSession } from '@/data/chapterAccess';
import { storyLanding } from '@/data/onboarding';
import type { StoryFile, StoryProgress } from '@/types';

const file: StoryFile = {
  version: 'test',
  acts: Array.from({ length: 5 }, (_, index) => ({
    id: 'act' + (index + 1),
    no: index + 1,
    title: '',
    summary: '',
    scene: { bg: '', tone: '' },
    entryRewards: [],
    unlocks: [],
    steps: [
      { id: 's' + (index + 1), title: '', hint: '', verify: 'attested' },
      { id: 'optional' + (index + 1), title: '', hint: '', verify: 'attested', optional: true },
    ],
    beats: Array.from({ length: 20 }, (_, n) => ({ id: String(n), text: '剧情', kind: 'narration' })),
  })),
};

const third: StoryProgress = { actId: 'act3', beat: 11, skipped: false, steps: ['s1', 's2'], unlocks: [] };

describe('走马灯选章', () => {
  it('前置条件未完成时不接受深链跳章', () => {
    expect(chapterSession(file, null, 'act5')?.act.no).toBe(1);
    expect(chapterSession(file, third, 'act5')?.act.no).toBe(3);
    expect(chapterAccess(null, null).unlocked).toEqual([]);
  });

  it('旧幕从开头只读回看，回看结束仍能续读第三幕第12句', () => {
    expect(chapterSession(file, third, 'act1')).toMatchObject({ start: 0, replay: true });
    expect(chapterSession(file, third, null)).toMatchObject({ start: 11, replay: false });
    expect(storyLanding(file, third)).toBe('/play/story?act=act3&resume=1');
    expect(chapterExit(file.acts[0], file.acts[1], true)).toBe('/play/hub?chapter=1');
  });

  it('必做完成、可选签到未完成，允许第四幕，保留第三幕未读完的尾声', () => {
    const progress = { ...third, steps: [...third.steps, 's3'] };
    expect(chapterAccess(file, progress)).toEqual({ unlocked: [1, 2, 3, 4], completed: [1, 2], current: 3 });
    expect(chapterAccess(file, { ...progress, beat: 19 })).toEqual({
      unlocked: [1, 2, 3, 4],
      completed: [1, 2, 3],
      current: 4,
    });
    expect(chapterExit(file.acts[2], file.acts[3], false)).toBe('/play/hub?chapter=4');
    expect(chapterExit(file.acts[4], undefined, false)).toBe('/play/hub?chapter=5');
  });

  it('全局跳过的账号五幕均可只读回看', () => {
    const skipped = { ...third, skipped: true };
    expect(chapterAccess(file, skipped).completed).toEqual([1, 2, 3, 4, 5]);
    expect(chapterSession(file, skipped, 'act4')).toMatchObject({ start: 0, replay: true });
  });
});

it('预开全章账号保留第一幕初始进度，后续章节可只读预览', () => {
  const progress = { actId: 'act1', maxActId: 'act5', beat: 0, skipped: false, steps: [], unlocks: [] };
  expect(chapterAccess(file, progress)).toEqual({ unlocked: [1, 2, 3, 4, 5], completed: [], current: 1 });
  expect(chapterSession(file, progress, 'act5')).toMatchObject({ start: 0, replay: true });
  expect(chapterSession(file, progress, null)).toMatchObject({ start: 0, replay: false });
});
