import { useSyncExternalStore } from 'react';

// 隐私政策同意标记：只存本机（localStorage），一次同意长期有效；
// 政策内容升级时 bump 版本号，老标记失效、重新征询一次。这是 UI 同意状态，
// 与服务端存档无关，也刻意不进账号数据——同意发生在登录之前。
const STORAGE_KEY = 'fz-privacy-consent';
export const PRIVACY_VERSION = '2026-12-07';

type Listener = () => void;
const listeners = new Set<Listener>();
/** localStorage 不可用（隐私模式、配额满）时的会话内兜底。 */
let memoryAccepted = false;

function readConsent(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function privacyAccepted(): boolean {
  return memoryAccepted || readConsent() === PRIVACY_VERSION;
}

export function acceptPrivacy(): void {
  memoryAccepted = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, PRIVACY_VERSION);
  } catch {
    /* 会话内生效即可 */
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 组件里读取同意状态；同意后立即触发重渲染，门禁随之推进。 */
export function usePrivacyAccepted(): boolean {
  return useSyncExternalStore(subscribe, privacyAccepted, () => false);
}