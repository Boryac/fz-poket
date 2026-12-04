// 主项目 → 菜总出门的 UR 联动桥（为后续「两个部分」正式联通预留）。
// 接入方式（三选一，均为幂等）：
//   1. 同文档调用 window.caizong.unlockURCard('card-ur-02-chuanzheng-chuanzheng')
//   2. iframe / 父窗口 postMessage({ type: 'caizong:unlock-ur', cardId: 'card-ur-02-chuanzheng-chuanzheng' })
//   3. URL 预览：?urCard=card-ur-02-chuanzheng（联调用，读取后从地址栏移除）
import { UR_CARD_BY_ID } from './data';
import { useGame } from './store';

export const UR_BRIDGE_EVENT = 'caizong:unlock-ur';

interface CaizongBridge {
  unlockURCard: (cardId: string) => boolean;
}

declare global {
  interface Window {
    caizong?: CaizongBridge;
  }
}

/** 收到主项目的一张 UR 卡：只接受 UR_CARDS 目录里的 id，解锁对应隐藏地点。 */
export function unlockURFromMainGame(cardId: string): boolean {
  if (!UR_CARD_BY_ID.has(cardId)) return false;
  return useGame.getState().unlockURCard(cardId);
}

/** App 启动时安装：URL 预览 + postMessage + 同文档 CustomEvent + window API。 */
export function installURBridge(): () => void {
  if (typeof window === 'undefined') return () => {};

  // 1) URL 预览 / 联调
  try {
    const url = new URL(window.location.href);
    const cardId = url.searchParams.get('urCard');
    if (cardId) {
      unlockURFromMainGame(cardId);
      url.searchParams.delete('urCard');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    /* 地址不可解析时跳过 */
  }

  // 2) 未来主项目放 iframe 时：postMessage
  const onMessage = (event: MessageEvent) => {
    // 模块只由主程序同源托管；拒绝跨源页面伪造 UR 解锁消息。
    if (event.origin !== window.location.origin) return;
    const data = event.data as { type?: unknown; cardId?: unknown } | null;
    if (data?.type === UR_BRIDGE_EVENT && typeof data.cardId === 'string') {
      unlockURFromMainGame(data.cardId);
    }
  };
  // 3) 同文档联动：CustomEvent
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<{ cardId?: unknown }>).detail;
    if (typeof detail?.cardId === 'string') unlockURFromMainGame(detail.cardId);
  };
  window.addEventListener('message', onMessage);
  window.addEventListener(UR_BRIDGE_EVENT, onCustom as EventListener);

  // 4) 同窗口直接调用（正式并入主项目时最直接）
  window.caizong = { ...(window.caizong ?? {}), unlockURCard: unlockURFromMainGame };

  return () => {
    window.removeEventListener('message', onMessage);
    window.removeEventListener(UR_BRIDGE_EVENT, onCustom as EventListener);
  };
}
