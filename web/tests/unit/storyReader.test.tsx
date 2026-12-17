import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StoryPage from '@/pages/StoryPage';
import { useStoryStore } from '@/store/useStoryStore';
import { useCinemaStore } from '@/stores/useCinemaStore';
import type { StoryFile } from '@/types';

vi.mock('@/vendor/openpack/sfx', () => ({
  kickAudio: vi.fn(async () => true),
  playStoryMusic: vi.fn(),
  silenceMusic: vi.fn(),
  playStorySfx: vi.fn(),
}));

const file: StoryFile = {
  version: 'test',
  acts: [1, 2].map((no) => ({
    id: 'act' + no,
    no,
    title: '第' + no + '幕',
    summary: '',
    scene: { bg: '', tone: '' },
    entryRewards: [],
    unlocks: [],
    steps: [{ id: 's' + no, title: '', hint: '', verify: 'attested', route: '/story' }],
    beats: [
      { id: 'a', kind: 'narration', text: '章首' },
      { id: 'b', kind: 'task', step: 's' + no, text: '任务' },
      { id: 'c', kind: 'narration', text: '尾声' },
    ],
  })),
};
const putPointer = vi.fn(async () => {});
const completeStep = vi.fn(async () => true);
const container = document.createElement('div');
let root: Root;

function Destination() {
  return <span>{useLocation().search}</span>;
}

async function mount(actNo: number, ready = true) {
  useCinemaStore.setState({ storyAct: actNo, storyReady: ready });
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/play/story?act=act' + actNo]}>
        <Routes>
          <Route path="/play/story" element={<StoryPage />} />
          <Route path="/play/hub" element={<Destination />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
}

async function click(selector = '.story-box') {
  const button = container.querySelector<HTMLElement>(selector);
  expect(button).toBeTruthy();
  await act(async () => button?.click());
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.useFakeTimers();
  root = createRoot(container);
  useStoryStore.setState({
    loaded: true,
    file,
    putPointer,
    completeStep,
    progress: { actId: 'act2', beat: 1, skipped: false, steps: ['s1'], unlocks: [] },
  });
});

afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('剧情舞台与书签', () => {
  it('舞台就绪后才显示正文，回看经过任务与片尾时不提交任何写入', async () => {
    await mount(1, false);
    expect(container.textContent).toBe('');
    await act(async () => useCinemaStore.setState({ storyReady: true }));
    expect(container.textContent).toContain('章首');
    await click();
    expect(container.textContent).toContain('任务');
    await click();
    expect(container.textContent).toContain('尾声');
    await click('.story-box .story-btn');
    expect(container.textContent).toBe('?chapter=1');
    act(() => vi.advanceTimersByTime(800));
    expect(putPointer).not.toHaveBeenCalled();
    expect(completeStep).not.toHaveBeenCalled();
  });

  it('主线回到上次所在任务而不重新发放入场奖励', async () => {
    await mount(2);
    expect(container.textContent).toContain('任务');
    expect(putPointer).not.toHaveBeenCalled();
    await click();
    await click('.story-handoff .story-btn.primary');
    expect(completeStep).toHaveBeenCalledWith('s2');
  });

  it('快速离场时只提交最新位置', async () => {
    useStoryStore.setState({ progress: { actId: 'act2', beat: 0, skipped: false, steps: ['s1'], unlocks: [] } });
    await mount(2);
    await click();
    await click('.story-topbar button:nth-child(2)');
    expect(putPointer).toHaveBeenCalledExactlyOnceWith('act2', 1);
  });
});
