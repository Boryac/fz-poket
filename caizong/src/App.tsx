import { useCallback, useEffect, useRef, useState } from 'react';
import { AchievementsSheet } from './components/AchievementsSheet';
import type { TabKey } from './components/BottomNav';
import { BuildSheet } from './components/BuildSheet';
import { FeatureSheetHost } from './components/FeatureSheetHost';
import { FurnitureSheet } from './components/FurnitureSheet';
import { MailSheet } from './components/MailSheet';
import { MenuSheet } from './components/MenuSheet';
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
    /* ignore */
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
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

  useEffect(() => {
    let cancelled = false;
    setBootPhase('connecting');
    void (async () => {
      const session = await initOnline();
      if (!session || useOnline.getState().status !== 'online') {
        if (!cancelled) setBootPhase('error');
        return;
      }
      if (session.linkSnapshot) applyLinkSnapshot(session.linkSnapshot as LinkSnapshot);
      if (cancelled) return;
      setBootPhase('ready');
      void flushNow().then(() => {
        if (!cancelled) notifyParent({ type: 'caizong:ready', dust: useGame.getState().dust });
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [bootAttempt]);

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
      if (names.length > 0) {
        notify(names.length <= 2 ? `解锁成就：${names.join('、')}` : `解锁 ${names.length} 项成就`);
      }
    }
    if (achievements.length > 0) {
      seenAchievements.current = achievements;
      saveAnnounced(achievements);
    }
  }, [achievements, notify]);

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
        ? `收到明信片《${cards[0].title}》`
        : `收到 ${cards.length} 张明信片`,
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
      notify('还在路上');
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
      ? '连接小店中…'
      : loginRequired
        ? '请先登录主程序'
        : '连线中断';
    const copy = bootPhase === 'connecting'
      ? '正在读取存档'
      : loginRequired
        ? '登录后回到菜总的小店'
        : (onlineError || '请回到主程序重试');
    return (
      <div className="app-bg">
        <div className="phone">
          <div className="phone-inner boot-center">
            <div className="boot-card">
              <div className="boot-kicker">FZ POKET!</div>
              <h1 className="font-display">{title}</h1>
              <p>{copy}</p>
              {bootPhase !== 'connecting' && (
                <div className="boot-actions">
                  {loginRequired ? (
                    <button
                      type="button"
                      className="btn primary big"
                      onClick={() => {
                        const login = '/play/login?return=/play/growth';
                        if (window.parent !== window) {
                          window.parent.postMessage({ type: 'caizong:login-required' }, parentOrigin());
                        } else {
                          window.location.assign(login);
                        }
                      }}
                    >
                      去登录
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn primary big"
                      onClick={() => setBootAttempt((n) => n + 1)}
                    >
                      重新连接
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn big"
                    onClick={() => {
                      if (window.parent !== window) {
                        window.parent.postMessage({ type: 'caizong:back-to-main' }, parentOrigin());
                      } else {
                        window.location.assign(mainUrl());
                      }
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
            <HomeScreen onFurnish={()=>setFurnitureOpen(true)} onBuild={()=>setBuildOpen(true)}
              onNavigate={setTab}
              onOpenMail={() => setMailOpen(true)}
              onOpenReturn={claim}
              notify={notify}
            />
          )}
          {tab === 'garden' && <GardenScreen notify={notify} />}
          {tab === 'trip' && <TripScreen onClaim={claim} notify={notify} />}
          {tab === 'album' && <AlbumScreen notify={notify} />}
          {tab === 'bag' && <BagScreen notify={notify} onOpenBuild={() => setBuildOpen(true)} />}

          <TopBar
            tab={tab}
            onBackHome={() => setTab('home')}
            onBackMain={exitToMain}
            onOpenMenu={() => setMenuOpen(true)}
            onOpenExchange={() => setTab('bag')}
            notify={notify}
          />

          {toast && <div className="toast">{toast}</div>}

          <MenuSheet
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            onOpenMail={() => setMailOpen(true)}
            onOpenFurniture={() => setFurnitureOpen(true)}
            onOpenBuild={() => setBuildOpen(true)}
            onOpenAchievements={() => setAchievementsOpen(true)}
            onOpenOnline={() => setOnlineOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <MailSheet open={mailOpen} onClose={() => setMailOpen(false)} />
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
              notify('已收下新人礼包');
            }}
          />
        </div>
      </div>
    </div>
  );
}
