// 故事模式纯逻辑单测：解锁推导、任务选取、句号推进、路由与发光锚点映射。
import { describe, expect, it } from 'vitest';
import type { StoryFile, StoryUnlockKey } from '@/types';
import {
  actRequiredDone,
  completedSet,
  currentTask,
  deriveUnlocks,
  describeGranted,
  firstOpenStep,
  glowAnchorFor,
  nextBeatIndex,
  optionalSteps,
  requiredSteps,
  resolveUnlocks,
  storyRoute,
} from '@/data/story';

const file: StoryFile = {
  version: 'test',
  acts: [
    {
      id: 'act1',
      no: 1,
      title: '第一幕',
      summary: '',
      scene: { bg: 'act1-bg-landscape.webp', tone: '' },
      unlocks: ['open', 'collection'],
      entryRewards: [],
      beats: [
        { id: 'act1.b1', kind: 'narration', text: '旁白。' },
        { id: 'act1.b2', kind: 'say', who: 'rongrong', text: '对白。' },
        { id: 'act1.b3', kind: 'task', step: 's1-1', text: '交接。' },
      ],
      steps: [
        { id: 's1-1', title: '开第一包', hint: '', route: '/pack/open', verify: 'pack_opened' },
        { id: 's1-2', title: '收进图鉴', hint: '', route: '/collection', verify: 'cards_owned_min' },
      ],
    },
    {
      id: 'act2',
      no: 2,
      title: '第二幕',
      summary: '',
      scene: { bg: 'act2-bg-landscape.webp', tone: '' },
      unlocks: ['open', 'collection', 'shop', 'exchange'],
      entryRewards: [],
      beats: [{ id: 'act2.b1', kind: 'narration', text: '旁白。' }],
      steps: [
        { id: 's2-1', title: '再开一包', hint: '', route: '/pack/open', verify: 'duplicate_min' },
        { id: 's2-2', title: '巷口签到', hint: '', route: '/checkin', verify: 'checkin_success', optional: true },
      ],
    },
  ],
};

describe('剧情路由与发光锚点', () => {
  it('约定路由映射到真实路由', () => {
    expect(storyRoute('/pack/open')).toBe('/play/packs');
    expect(storyRoute('/collection/decompose')).toBe('/play/collection');
    expect(storyRoute('/checkin')).toBe('/play/map');
    expect(storyRoute('/home')).toBe('/play/map');
    expect(storyRoute('/battle')).toBe('/play/battle');
    expect(storyRoute('/growth')).toBe('/play/growth');
    expect(storyRoute('/exchange')).toBe('/play/exchange');
    expect(storyRoute(undefined)).toBe('/play/map');
    expect(storyRoute('/unknown')).toBe('/play/map');
  });

  it('按路由落到真实页面的发光锚点', () => {
    expect(glowAnchorFor('/play/packs')).toBe('open.pack');
    expect(glowAnchorFor('/play/collection')).toBe('collection.card');
    expect(glowAnchorFor('/play/map')).toBe('map.sheet');
    expect(glowAnchorFor('/play/battle')).toBe('battle.stake');
    expect(glowAnchorFor('/play/story')).toBeUndefined();
  });
});

describe('解锁推导', () => {
  it('从未进入剧情时按第一幕解锁，保证开包页可用', () => {
    expect(deriveUnlocks(file, null)).toEqual(['open', 'collection']);
    expect(deriveUnlocks(file, { actId: '', beat: 0, skipped: false, steps: [], unlocks: [] })).toEqual([
      'open',
      'collection',
    ]);
  });

  it('按幕累计解锁，单调不减', () => {
    const a1 = deriveUnlocks(file, { actId: 'act1', beat: 0, skipped: false, steps: [], unlocks: [] });
    const a2 = deriveUnlocks(file, { actId: 'act2', beat: 0, skipped: false, steps: [], unlocks: [] });
    expect(a1).toEqual(['open', 'collection']);
    expect(a2).toEqual(['open', 'collection', 'shop', 'exchange']);
    expect(a1.every((key) => a2.includes(key))).toBe(true);
  });

  it('跳过剧情则全部解锁', () => {
    expect(deriveUnlocks(file, { actId: '', beat: 0, skipped: true, steps: [], unlocks: [] })).toEqual([
      'open',
      'collection',
      'shop',
      'exchange',
    ]);
  });
});

describe('当前任务', () => {
  const progress = (steps: string[], actId = 'act1') => ({
    actId,
    beat: 0,
    skipped: false,
    steps,
    unlocks: [],
  });

  it('取当前幕第一个未完成的必做步骤', () => {
    const task = currentTask(file, progress([]));
    expect(task?.step.id).toBe('s1-1');
  });

  it('跳过已完成步骤，忽略可选步骤', () => {
    const task = currentTask(file, progress(['s1-1']));
    expect(task?.step.id).toBe('s1-2');

    // 必做全完成时，可选步骤不作为当前任务
    const done = currentTask(file, progress(['s1-1', 's1-2']));
    expect(done).toBeNull();
  });

  it('可选步骤单独列出，不计入必做进度', () => {
    const act2 = file.acts[1];
    const done = completedSet(progress(['s2-1'], 'act2'));
    expect(requiredSteps(act2, done).map((step) => step.id)).toEqual([]);
    expect(optionalSteps(act2, done).map((step) => step.id)).toEqual(['s2-2']);
    expect(actRequiredDone(act2, done)).toBe(true);
    // 必做全完成后，跳过本幕不路由到可选步骤（交给下一幕）。
    expect(firstOpenStep(act2, done)).toBeUndefined();
  });

  it('跳过剧情或没有进度时不产生任务', () => {
    expect(currentTask(file, { actId: 'act1', beat: 0, skipped: true, steps: [], unlocks: [] })).toBeNull();
    expect(currentTask(file, null)).toBeNull();
  });
});

describe('句号推进', () => {
  it('末句返回 -1，其余返回下一句', () => {
    expect(nextBeatIndex(file.acts[0], 0)).toBe(1);
    expect(nextBeatIndex(file.acts[0], 1)).toBe(2);
    expect(nextBeatIndex(file.acts[0], 2)).toBe(-1);
  });
});

describe('奖励文案', () => {
  it('多个卡包合并成一句，不重复三遍', () => {
    expect(
      describeGranted(['pack:a', 'pack:b', 'pack:c']),
    ).toBe('3 个剧情卡包已放入开包页');
    expect(describeGranted(['pack:a'])).toBe('剧情卡包已放入开包页');
  });

  it('同类货币累加，异类按序拼接', () => {
    expect(describeGranted(['dust:20', 'pack:a', 'dust:30'])).toBe('剧情卡包已放入开包页 · 获得 50 点尘');
    expect(describeGranted(['fragments:20', 'cards:6'])).toBe('获得 20 个碎片 · 获得 6 张卡牌');
  });

  it('空列表与未知条目回落到通用文案', () => {
    expect(describeGranted([])).toBe('剧情奖励已到账');
    expect(describeGranted(['unknown'])).toBe('剧情奖励已到账');
  });
});

describe('解锁解析', () => {
  it('服务端 unlocks 优先于本地 actId 推导（内部号：剧情在 act1 但已全解锁）', () => {
    const all: StoryUnlockKey[] = ['open', 'collection', 'shop', 'exchange', 'battle', 'growth'];
    const progress = { actId: 'act1', beat: 0, skipped: false, steps: [], unlocks: all };
    expect(resolveUnlocks(file, progress)).toEqual(all);
    // 无服务端解锁时回落到本地推导（act1 仅两解锁）
    expect(resolveUnlocks(file, { ...progress, unlocks: [] })).toEqual(['open', 'collection']);
    expect(resolveUnlocks(null, { ...progress, unlocks: [] })).toEqual([]);
  });
});
