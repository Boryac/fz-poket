// 启动门禁纯逻辑单测：步骤顺序、完成判定、落点与安全返回路径。
import { describe, expect, it } from 'vitest';
import type { StoryFile, StoryProgress } from '@/types';
import {
  isEntryPath,
  isEntryUrl,
  isLoginExempt,
  loginRedirect,
  onboardingLanding,
  onboardingState,
  safeReturnPath,
  storyLanding,
} from '@/data/onboarding';

const file: StoryFile = {
  version: 'test',
  acts: [
    {
      id: 'act1',
      no: 1,
      title: '第一幕',
      summary: '',
      scene: { bg: 'a.webp', tone: '' },
      unlocks: ['open', 'collection'],
      entryRewards: [],
      beats: [
        { id: 'act1.b1', kind: 'narration', text: '开场。' },
        { id: 'act1.b2', kind: 'task', step: 's1-1', text: '去开包。' },
      ],
      steps: [
        { id: 's1-1', title: '开一包', hint: '', route: '/pack/open', verify: 'pack_opened' },
        { id: 's1-2', title: '收图鉴', hint: '', route: '/collection', verify: 'attested' },
      ],
    },
    {
      id: 'act2',
      no: 2,
      title: '第二幕',
      summary: '',
      scene: { bg: 'b.webp', tone: '' },
      unlocks: ['open', 'collection', 'shop', 'exchange', 'battle', 'growth'],
      entryRewards: [],
      beats: [{ id: 'act2.b1', kind: 'narration', text: '第二幕。' }],
      steps: [{ id: 's2-1', title: '逛商店', hint: '', route: '/exchange', verify: 'attested' }],
    },
  ],
};

function progress(partial: Partial<StoryProgress> = {}): StoryProgress {
  return { actId: '', beat: 0, skipped: false, steps: [], unlocks: ['open', 'collection'], ...partial };
}

const base = { privacy: true, loggedIn: true, storyLoaded: true, file };

describe('门禁顺序', () => {
  it('未同意隐私政策时永远先看政策（哪怕已登录/剧情已完成）', () => {
    const state = onboardingState({
      ...base,
      privacy: false,
      progress: progress({ skipped: true }),
    });
    expect(state.step).toBe('privacy');
  });

  it('已同意但未登录：进入登录步骤', () => {
    expect(onboardingState({ ...base, loggedIn: false, progress: null }).step).toBe('login');
  });

  it('已登录但剧本未加载：等待，不跳到剧情', () => {
    expect(onboardingState({ ...base, storyLoaded: false, progress: progress() }).step).toBe('pending');
  });

  it('剧本加载失败但已结束加载：放行，避免锁死', () => {
    expect(onboardingState({ ...base, file: null, progress: progress() }).step).toBe('free');
  });

  it('剧情未完成：进入剧情步骤', () => {
    const state = onboardingState({ ...base, progress: progress() });
    expect(state.step).toBe('story');
    expect(state.storyDone).toBe(false);
  });

  it('剧情跳过或五幕必做全完成：跳过剧情步骤', () => {
    expect(onboardingState({ ...base, progress: progress({ skipped: true }) }).step).toBe('free');
    const done = onboardingState({
      ...base,
      progress: progress({ actId: 'act2', steps: ['s1-1', 's1-2', 's2-1'] }),
    });
    expect(done.storyDone).toBe(true);
    expect(done.unlocksDone).toBe(true);
    expect(done.step).toBe('free');
  });

  it('剧情完成但解锁不齐：补逐步开启步骤', () => {
    const inconsistent = onboardingState({
      ...base,
      progress: progress({ actId: 'act1', steps: ['s1-1', 's1-2', 's2-1'] }),
    });
    expect(inconsistent.storyDone).toBe(true);
    expect(inconsistent.unlocksDone).toBe(false);
    expect(inconsistent.step).toBe('unlock');
    expect(onboardingLanding('unlock', file, progress({ actId: 'act1', steps: ['s1-1', 's1-2', 's2-1'] })))
      .toBe('/play/story?act=act2');
  });
});

describe('剧情落点', () => {
  it('从第一个必做未完成的幕继续', () => {
    const p = progress({ actId: 'act1', steps: ['s1-1'] });
    expect(storyLanding(file, p)).toBe('/play/story?act=act1');
  });

  it('本幕完成、下一幕未开始时落到下一幕', () => {
    const p = progress({ actId: 'act1', steps: ['s1-1', 's1-2'] });
    expect(storyLanding(file, p)).toBe('/play/story?act=act2');
  });

  it('同一幕已有阅读位置时带 resume=1，避免从头重播', () => {
    const p = progress({ actId: 'act1', beat: 1, steps: [] });
    expect(storyLanding(file, p)).toBe('/play/story?act=act1&resume=1');
  });
});

describe('路由判定', () => {
  it('只有启动入口会触发剧情引导', () => {
    expect(isEntryPath('/')).toBe(true);
    expect(isEntryPath('/play')).toBe(true);
    expect(isEntryPath('/play/map')).toBe(true);
    expect(isEntryPath('/play/packs')).toBe(false);
    expect(isEntryPath('/play/story')).toBe(false);
    expect(isEntryUrl('/')).toBe(true);
    expect(isEntryUrl('/play/map')).toBe(true);
    expect(isEntryUrl('/play/map?poi=poi-sanfang')).toBe(false);
  });

  it('未登录仍可访问登录、隐私、设置与分享页', () => {
    for (const path of ['/play/login', '/play/privacy', '/play/settings', '/play/settings/preferences', '/play/share/x']) {
      expect(isLoginExempt(path), path).toBe(true);
    }
    for (const path of ['/play/map', '/play/packs', '/play/story', '/play/growth']) {
      expect(isLoginExempt(path), path).toBe(false);
    }
  });

  it('登录跳转带回原目标且只接受站内返回地址', () => {
    expect(loginRedirect('/play/packs', '?x=1')).toBe(
      `/play/login?return=${encodeURIComponent('/play/packs?x=1')}`,
    );
    expect(loginRedirect('/play/login', '')).toBe('/play/login');
    expect(safeReturnPath('/play/battle')).toBe('/play/battle');
    expect(safeReturnPath('https://evil.example/play/map')).toBe('/play/map');
    expect(safeReturnPath('/play/login')).toBe('/play/map');
    expect(safeReturnPath('/play/privacy', '/play/settings')).toBe('/play/settings');
    expect(safeReturnPath(null, '/play/settings')).toBe('/play/settings');
  });
});