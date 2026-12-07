import { useCallback, useEffect, useRef, useState } from 'react';
import { AchievementsSheet } from './components/AchievementsSheet';
import { BottomNav, type TabKey } from './components/BottomNav';
import { BuildSheet } from './components/BuildSheet';
import { FeatureSheetHost } from './components/FeatureSheetHost';
import { FurnitureSheet } from './components/FurnitureSheet';
import { NewbieGiftSheet } from './components/NewbieGiftSheet';
import { OnlineSheet } from './components/OnlineSheet';
import { ReturnSheet } from './components/ReturnSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { TopBar } from './components/TopBar';
import { ACHIEVEMENTS, POSTCARD_BY_ID } from './game/data';
import { initOnline, flushNow, postFeedEvent, useOnline } from './game/online';
import { applyLinkSnapshot, exitToMain, mainUrl, type LinkSnapshot } from './game/link';
import { setFeatureNotifier } from './game/featureHooks';
import { useGame } from './game/store';
import './features';
import type { Journey, LootEntry, MailDelivery } from './game/types';
import { AlbumScreen } from './screens/AlbumScreen';
import { BagScreen } from './screens/BagScreen';
import { GardenScreen } from './screens/GardenScreen';
import { HomeScreen } from './screens/HomeScreen';
import { TripScreen } from './screens/TripScreen';

interface ReturnData {
  loot: LootEntry[];
  journey: Journey | null;
  mail: MailDelivery[];
}

function parentOrigin(): string {
  try {
    if (document.referrer) return new URL(document.referrer).origin;
  } catch {
    /* same-origin iframe */
  }
  return window.location.origin;
}

function notifyParent(message: unknown): void {
  if (window.parent === window) return;
  window.parent.postMessage(message, parentOrigin());
}

// 成就公告标记：记录本机已弹过的成就，保证「首次获取才弹一次」。
// 这是 UI 公告状态而非存档数据，与服务端权威存档不冲突；同源 iframe 重载共享。
const ANNOUNCED_KEY = 'cz-ach-announced';

function loadAnnounced(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(ANNOUNCED_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveAnnounced(ids: string[]): void {
  try {
    localStorage.setItem(ANNOUNCED_KEY, JSON.stringify(ids));
  } catch {
    /* 隐私模式等场景下退化为仅会话内生效 */
  }
}

export default function App() {
  const boot = useGame((s) => s.boot);
  const newbieGiftClaimed = useGame((s) => s.newbieGiftClaimed);
  const claimNewbieGift = useGame((s) => s.claimNewbieGift);
  const achievements = useGame((s) => s.achievements);
  const mailbox = useGame((s) => s.mailbox);
  const checkMail = useGame((s) => s.checkMail);
  const checkVisitor = useGame((s) => s.checkVisitor);
  const featureTick = useGame((s) => s.featureTick);
  const [tab, setTab] = useState<TabKey>('home');
  const [buildOpen, setBuildOpen] = useState(false);
  const [furnitureOpen, setFurnitureOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [returnData, setReturnData] = useState<ReturnData | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [bootPhase, setBootPhase] = useState<'connecting' | 'ready' | 'error'>('connecting');
  const [bootAttempt, setBootAttempt] = useState(0);
  const onlineError = useOnline((s) => s.error);
  const blockCode = useOnline((s) => s.blockCode);
  const toastTimer = useRef<number | null>(null);
  const seenAchievements = useRef<string[]>(loadAnnounced());
  const seenMail = useRef<Set<string> | null>(null);
  const sessionStart = useRef(Date.now());

  useEffect(() => {
    boot();
  }, [boot]);

  // 账号/存档必须先由主程序会话确认，再渲染游戏；本机不做任何存档持久化。
  useEffect(() => {
    let cancelled = false;
    setBootPhase('connecting');
    void (async () => {
      const session = await initOnline();
      if (!session || useOnline.getState().status !== 'online') {
        if (!cancelled) setBootPhase('error');
        return;
      }
      // session 已带回主程序快照与联动目录，直接落地，不再额外请求。
      if (session.linkSnapshot) applyLinkSnapshot(session.linkSnapshot as LinkSnapshot);
      if (cancelled) return;
      // 存档已随 session 拿到，界面不必等落盘；主程序要等落盘完成后再拉联动数字。
      setBootPhase('ready');
      void flushNow().then(() => {
        if (!cancelled) notifyParent({ type: 'caizong:ready', dust: useGame.getState().dust });
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [bootAttempt]);

  // 主程序退出前会请求一次 flush，拿到 synced 再拉取联动快照。
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (event.origin !== window.location.origin && event.origin !== parentOrigin()) return;
      if ((event.data as { type?: string } | null)?.type !== 'caizong:sync-request') return;
      void flushNow().then(() => {
        (event.source as WindowProxy | null)?.postMessage({ type: 'caizong:synced' }, event.origin);
      });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // 来信和访客都按真实时间推进：全部在 App 里统一轮询，切到任何页都不会停
  useEffect(() => {
    const tick = () => {
      checkMail();
      checkVisitor();
      featureTick();
    };
    tick();
    const timer = window.setInterval(tick, 4_000);
    return () => window.clearInterval(timer);
  }, [checkMail, checkVisitor, featureTick]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    setFeatureNotifier(notify);
  }, [notify]);

  useEffect(() => {
    const fresh = achievements.filter((id) => !seenAchievements.current.includes(id));
    if (fresh.length > 0) {
      const names = ACHIEVEMENTS.filter((a) => fresh.includes(a.id)).map((a) => a.name);
      notify(`解锁成就：${names.join('、')}`);
    }
    // 空档首渲染（hydration 之前）既不覆盖基线也不回写：否则会清掉公告标记，
    // 导致每次重载 iframe 都把服务端已有成就当成新解锁重复弹窗。
    if (achievements.length > 0) {
      seenAchievements.current = achievements;
      saveAnnounced(achievements);
    }
  }, [achievements, notify]);

  // 新到一封途中来信：轻提示；SSR/UR 顺手上全服动态
  useEffect(() => {
    const seen = seenMail.current;
    if (!seen) {
      seenMail.current = new Set(mailbox.map((letter) => letter.id));
      return;
    }
    const fresh = mailbox.filter((letter) => !seen.has(letter.id) && letter.arrivedAt >= sessionStart.current);
    for (const letter of mailbox) seen.add(letter.id);
    if (fresh.length === 0) return;
    const cards = fresh.flatMap((letter) => {
      const card = POSTCARD_BY_ID.get(letter.postcardId);
      return card ? [card] : [];
    });
    if (cards.length === 0) return;
    notify(
      cards.length === 1
        ? `菜总寄回一张明信片《${cards[0].title}》`
        : `菜总寄回了 ${cards.length} 张明信片`,
    );
    for (const card of cards) {
      if (card.rarity === 'SSR' || card.rarity === 'UR') {
        void postFeedEvent('postcard', `旅途中寄回了 ${card.rarity} 明信片《${card.title}》`, card.rarity);
      }
    }
  }, [mailbox, notify]);

  const claim = useCallback(() => {
    const state = useGame.getState();
    const result = state.claimTrip();
    if (!result) {
      notify('菜总还没回来呢，再等等。');
      return;
    }
    const ret = useGame.getState().lastReturn;
    setReturnData(ret ?? { loot: result, journey: null, mail: [] });
    for (const entry of result) {
      if (entry.kind !== 'postcard' || !entry.postcardId) continue;
      const card = POSTCARD_BY_ID.get(entry.postcardId);
      if (card && (card.rarity === 'SSR' || card.rarity === 'UR')) {
        void postFeedEvent('postcard', `带回了 ${card.rarity} 明信片《${card.title}》`, card.rarity);
      }
    }
  }, [notify]);

  if (bootPhase !== 'ready') {
    const loginRequired = blockCode === 'login_required';
    const title = bootPhase === 'connecting'
      ? '正在连接主程序…'
      : loginRequired
        ? '请先登录主程序'
        : '主程序连线中断';
    const copy = bootPhase === 'connecting'
      ? '正在读取主程序账号与小店存档。'
      : loginRequired
        ? '菜总出门依附主程序账号，登录后直接回到这家小店。'
        : (onlineError || '请回到主程序后重试。');
    return (
      <div className="app-bg">
        <div className="phone">
          <div className="phone-inner" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
            <div style={{ width: '100%', maxWidth: 320, textAlign: 'center' }}>
              <div className="text-[11px] font-bold tracking-[2px]" style={{ color: 'var(--ink-500)' }}>FZ POKET!</div>
              <h1 className="font-display" style={{ margin: '10px 0 8px', fontSize: 22, fontWeight: 900 }}>
                {title}
              </h1>
              <p style={{ margin: 0, fontSize: 12, lineHeight: 1.7, color: 'var(--ink-500)' }}>
                {copy}
              </p>
              {bootPhase !== 'connecting' && (
                <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {loginRequired ? (
                    <button
                      type="button"
                      onClick={() => {
                        const login = '/play/login?return=/play/growth';
                        if (window.parent !== window) {
                          window.parent.postMessage({ type: 'caizong:login-required' }, parentOrigin());
                        } else {
                          window.location.assign(login);
                        }
                      }}
                      style={{
                        height: 44, borderRadius: 999, border: 'none', background: 'var(--ink-900)',
                        color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer',
                      }}
                    >
                      去登录
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setBootAttempt((n) => n + 1)}
                      style={{
                        height: 44, borderRadius: 999, border: 'none', background: 'var(--ink-900)',
                        color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer',
                      }}
                    >
                      重新连接
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (window.parent !== window) {
                        window.parent.postMessage({ type: 'caizong:back-to-main' }, parentOrigin());
                      } else {
                        window.location.assign(mainUrl());
                      }
                    }}
                    style={{
                      height: 44, borderRadius: 999, border: '1px solid var(--line-200)', background: 'transparent',
                      color: 'var(--ink-900)', fontSize: 14, fontWeight: 700, cursor: 'pointer',
                    }}
                  >
                    返回主程序
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-bg">
      <div className="phone">
        <div className="phone-inner">
          {tab === 'home' && (
            <HomeScreen
              onGoTrip={() => setTab('trip')}
              onOpenBuild={() => setBuildOpen(true)}
              onOpenFurniture={() => setFurnitureOpen(true)}
              onOpenReturn={claim}
              notify={notify}
            />
          )}
          {tab === 'garden' && <GardenScreen notify={notify} />}
          {tab === 'trip' && <TripScreen onClaim={claim} notify={notify} />}
          {tab === 'album' && <AlbumScreen notify={notify} />}
          {tab === 'bag' && <BagScreen notify={notify} onOpenBuild={() => setBuildOpen(true)} />}

          <TopBar
            onSettings={() => setSettingsOpen(true)}
            onOnline={() => setOnlineOpen(true)}
            onAchievements={() => setAchievementsOpen(true)}
            onBack={exitToMain}
          />
          <BottomNav tab={tab} onChange={setTab} />

          {toast && <div className="toast">{toast}</div>}

          <BuildSheet open={buildOpen} onClose={() => setBuildOpen(false)} notify={notify} />
          <FurnitureSheet open={furnitureOpen} onClose={() => setFurnitureOpen(false)} notify={notify} />
          <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} notify={notify} />
          <AchievementsSheet open={achievementsOpen} onClose={() => setAchievementsOpen(false)} notify={notify} />
          <OnlineSheet open={onlineOpen} onClose={() => setOnlineOpen(false)} notify={notify} />
          <FeatureSheetHost notify={notify} />
          <ReturnSheet
            open={!!returnData}
            loot={returnData?.loot ?? []}
            journey={returnData?.journey ?? null}
            mail={returnData?.mail ?? []}
            onClose={() => setReturnData(null)}
          />
          <NewbieGiftSheet
            open={!newbieGiftClaimed}
            onAccept={() => {
              claimNewbieGift();
              notify('收下了菜总的新人礼包');
            }}
          />
        </div>
      </div>
    </div>
  );
}
