// 存档同步：成功响应只有在服务端纠正了余额时才回写本地。
// 任何 useGame.setState 都会触发 online.ts 里的 subscribe → scheduleSync，
// 所以「余额未变也回写」会让每次成功响应再排队一次保存，形成存档循环。
// 存档内容与上次成功落盘一致时不发 PUT；只有草圃锚点在变时按空闲节奏落盘。
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeWindow {
  setTimeout: (fn: () => void) => number;
  clearTimeout: () => void;
  addEventListener: () => void;
  parent: FakeWindow;
}

// node 环境没有 window/document：给 online.ts 一个可观测的定时器队列。
const timers: Array<() => void> = [];
const fakeWindow: FakeWindow = {
  setTimeout: (fn) => {
    timers.push(fn);
    return timers.length;
  },
  clearTimeout: () => {},
  addEventListener: () => {},
  parent: null as unknown as FakeWindow,
};
fakeWindow.parent = fakeWindow;
vi.stubGlobal('window', fakeWindow);
vi.stubGlobal('document', { baseURI: 'https://example.test/caizong/', addEventListener: () => {} });

const { useGame } = await import('../../src/game/store');
const { flushNow, resetSyncTracking, syncNow, useOnline } = await import('../../src/game/online');

const saveResponse = () => ({
  ok: true,
  status: 200,
  json: async () => ({ version: 1, dust: serverDust }) as Record<string, unknown>,
});
let serverDust = 100;
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => saveResponse());
vi.stubGlobal('fetch', fetchMock);

beforeEach(() => {
  serverDust = 100;
  fetchMock.mockClear();
  resetSyncTracking();
  useOnline.setState({ status: 'online', syncError: null });
  useGame.setState({ booted: true, dust: 100 });
  timers.length = 0;
});

describe('存档同步的落盘判断', () => {
  it('存档内容没变时不发请求', async () => {
    await syncNow();
    useGame.setState({});
    await syncNow();
    await flushNow(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('只有草圃锚点在动时先不落盘，强制落盘和真实变化不受节流', async () => {
    useGame.setState({ cloverPatch: { amount: 3, updatedAt: 1 } });
    await syncNow();
    useGame.setState({ cloverPatch: { amount: 3, updatedAt: 2 } });
    await syncNow();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await syncNow({ force: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    useGame.setState({ cloverPatch: { amount: 4, updatedAt: 3 } });
    await syncNow();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('切后台的 flush 带 keepalive，请求体包含存档与差分基线', async () => {
    useGame.setState({ cloverPatch: { amount: 3, updatedAt: 1 } });
    await syncNow();
    useGame.setState({ cloverPatch: { amount: 3, updatedAt: 2 } });
    await flushNow(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toContain('/api/save');
    expect(init?.method).toBe('PUT');
    expect(init?.keepalive).toBe(true);
    const body = JSON.parse(String(init?.body)) as { save: { lastSeenAt: number }; baseDust: number; baseFragments: number };
    expect(Object.keys(body)).toEqual(['save', 'baseDust', 'baseFragments']);
    expect(body.save.lastSeenAt).toBeGreaterThan(0);
    expect(typeof body.baseDust).toBe('number');
    expect(typeof body.baseFragments).toBe('number');
  });

  it('落盘失败后同样的内容会重发', async () => {
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    await syncNow();
    expect(useOnline.getState().syncError).toBeTruthy();
    await syncNow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useOnline.getState().syncError).toBeNull();
  });
});

describe('存档同步的余额回写', () => {
  it('服务端余额与本地一致时，成功响应不再排队下一次同步', async () => {
    await syncNow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(timers).toHaveLength(0);
    expect(useOnline.getState().syncError).toBeNull();
  });

  it('服务端纠正余额时回写一次，补存一轮后停下', async () => {
    serverDust = 150;
    await syncNow();
    expect(useGame.getState().dust).toBe(150);
    expect(timers).toHaveLength(1);

    timers.splice(0).forEach((run) => run());
    await syncNow(); // 回写排队的那次同步已在途，这里只是等它落地。
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(timers).toHaveLength(0);
    expect(useGame.getState().dust).toBe(150);
  });

  it('请求期间本地余额又变了，就不用服务端余额覆盖', async () => {
    fetchMock.mockImplementationOnce(async () => {
      useGame.setState({ dust: 120 });
      return saveResponse();
    });
    serverDust = 150;
    await syncNow();
    expect(useGame.getState().dust).toBe(120);
  });

  it('PUT 携带上次服务端确认的余额作为差分基线', async () => {
    await syncNow();
    const first = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { baseDust: number };
    expect(first.baseDust).toBe(0);

    useGame.setState({ dust: 120 });
    await syncNow();
    const second = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { baseDust: number };
    expect(second.baseDust).toBe(100);
  });
});
