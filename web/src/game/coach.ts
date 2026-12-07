import { useSyncExternalStore } from 'react';

// 新手教练的显示偏好：只存本机（localStorage），与服务端存档无关，照音效偏好的做法。
// 关闭后教练不出现，剧情与任务进度不受影响；可随时在设置页重新打开。
const STORAGE_KEY = 'fz-coach-off';

type Listener = () => void;
const listeners = new Set<Listener>();
/** localStorage 不可用（隐私模式）时的会话内兜底。 */
let memoryDisabled = false;

function readDisabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return memoryDisabled;
  }
}

export function coachDisabled(): boolean {
  return readDisabled();
}

export function setCoachDisabled(disabled: boolean): void {
  memoryDisabled = disabled;
  try {
    if (disabled) window.localStorage.setItem(STORAGE_KEY, '1');
    else window.localStorage.removeItem(STORAGE_KEY);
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

/** 组件里读取教练开关；切换后立即触发重渲染。 */
export function useCoachDisabled(): boolean {
  return useSyncExternalStore(subscribe, coachDisabled, () => false);
}