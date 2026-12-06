import { expect } from '@playwright/test';

/**
 * 全栈探测：edge :8080 是否可用（bootstrap 对匿名会话返回 200）。
 * 非 real-mode（仅 vite SPA）环境下，依赖服务端接口的 e2e 必须自动跳过，
 * 不再要求本机全栈即可跑 CI。
 */
export async function edgeReachable(base = 'http://127.0.0.1:8080'): Promise<boolean> {
  try {
    const res = await fetch(`${base}/api/v1/bootstrap`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** 在每个测试开头调用：服务未起则跳过并给出提示。 */
export async function requireEdge(base = 'http://127.0.0.1:8080'): Promise<void> {
  expect(await edgeReachable(base), `服务未起：请先启动 edge :8080（全栈 e2e 需要）`).toBe(true);
}
