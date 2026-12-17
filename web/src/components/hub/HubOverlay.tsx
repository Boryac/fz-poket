import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HUB_SCROLL,
  HUB_STAGE_ACT1,
  STAGE_PLATE_OVERSCAN,
  TOTAL_CARDS,
  anchorFor,
  deriveUnlockedActs,
  isHotspotUnlocked,
  lockedActHint,
  summarizeCollection,
  type HubAnchor,
  type HubHotspot,
  type HubOrientation,
  type HubScrollEntry,
} from '@/data/hub';
import { resolveUnlocks } from '@/data/story';
import { useStoryStore } from '@/store/useStoryStore';
import { useGameStore } from '@/store/useGameStore';
import { useHubStore } from '@/stores/useHubStore';
import { fetchDivinationStatus, type DivinationStatus } from '@/api/endpoints';
import { cardThumbUrl, getCard } from '@/data/cards';
import { playSfx, unlockAudio } from '@/lib/dioramaAudio';

const DivinationModal = lazy(() => import('@/components/divination/DivinationModal'));

interface HubOverlayProps {
  orientation: HubOrientation;
  /** true = 3D 投影模式（CSS 坐标由舞台每帧写入 transform）；false = 2D 兜底（按 cover 布局计算像素） */
  projected: boolean;
  registerPin: (id: string, el: HTMLElement | null) => void;
}

function useCoverLayout(orientation: HubOrientation) {
  const [size, setSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 0,
    h: typeof window !== 'undefined' ? window.innerHeight : 0,
  }));
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return useMemo(() => {
    const artAspect = orientation === 'landscape' ? 16 / 9 : 9 / 16;
    // 与 WebGL 画心同口径：cover 后再 × 1.04 overscan，2D 兜底热点与 3D 投影完全对齐
    const over = STAGE_PLATE_OVERSCAN;
    const viewAspect = size.w / Math.max(1, size.h);
    let width: number;
    let height: number;
    if (viewAspect > artAspect) {
      width = size.w * over;
      height = (width / artAspect);
    } else {
      height = size.h * over;
      width = height * artAspect;
    }
    return { offsetX: (size.w - width) / 2, offsetY: (size.h - height) / 2, width, height };
  }, [orientation, size.w, size.h]);
}

function kindLabel(kind: HubHotspot['kind']): string {
  switch (kind) {
    case 'packs':
      return '开卡包';
    case 'collection':
      return '藏卡阁';
    case 'divination':
      return '每日祈福';
    default:
      return '';
  }
}

function primaryLabel(kind: HubHotspot['kind']): string {
  switch (kind) {
    case 'packs':
      return '进入开包';
    case 'collection':
      return '展开卷册';
    case 'divination':
      return '掷圣杯';
    default:
      return '进入';
  }
}

function resultLabel(result?: DivinationStatus['todayResult']): string {
  if (result === 'shengbei') return '圣杯';
  if (result === 'xiaobei') return '笑杯';
  if (result === 'yinbei') return '阴杯';
  return '已掷';
}

export function HubOverlay({ orientation, projected, registerPin }: HubOverlayProps) {
  const navigate = useNavigate();
  const stage = HUB_STAGE_ACT1;
  const [actKicker, actTitle] = useMemo(() => {
    const parts = stage.title.split(' · ');
    return [parts[0] ?? '', parts[1] ?? stage.title];
  }, [stage.title]);

  const file = useStoryStore((s) => s.file);
  const progress = useStoryStore((s) => s.progress);
  const packs = useGameStore((s) => s.packs);
  const cards = useGameStore((s) => s.cards);
  const soundEnabled = useGameStore((s) => s.soundEnabled);
  const toggleSound = useGameStore((s) => s.toggleSound);
  const mode = useGameStore((s) => s.mode);

  const focusNodeId = useHubStore((s) => s.focusNodeId);
  const setFocusNodeId = useHubStore((s) => s.setFocusNodeId);
  const setHoveredNodeId = useHubStore((s) => s.setHoveredNodeId);
  const resolvedQuality = useHubStore((s) => s.resolvedQuality);
  const setQualityOverride = useHubStore((s) => s.setQualityOverride);
  const revealDone = useHubStore((s) => s.revealDone);
  const finishReveal = useHubStore((s) => s.finishReveal);
  const replayReveal = useHubStore((s) => s.replayReveal);
  const sheet = useHubStore((s) => s.sheet);
  const setSheet = useHubStore((s) => s.setSheet);
  const divinationOpen = useHubStore((s) => s.divinationOpen);
  const setDivinationOpen = useHubStore((s) => s.setDivinationOpen);
  const lanternsLit = useHubStore((s) => s.lanternsLit);
  const toggleLantern = useHubStore((s) => s.toggleLantern);
  const toast = useHubStore((s) => s.toast);
  const setToast = useHubStore((s) => s.setToast);

  const unlocks = useMemo(() => resolveUnlocks(file, progress), [file, progress]);
  const unlockedActs = useMemo(() => deriveUnlockedActs(file, progress), [file, progress]);
  const unopened = useMemo(() => packs.filter((p) => p.status === 'unopened').length, [packs]);
  const collection = useMemo(() => summarizeCollection(cards), [cards]);
  const ownedCards = useMemo(
    () =>
      collection.byCard
        .map((item) => ({ ...item, def: getCard(item.cardDefId) }))
        .filter((item): item is { cardDefId: string; count: number; def: NonNullable<ReturnType<typeof getCard>> } => Boolean(item.def)),
    [collection],
  );
  const cover = useCoverLayout(orientation);

  const [divStatus, setDivStatus] = useState<DivinationStatus | null>(null);
  const refreshDivination = useCallback(() => {
    if (mode === 'demo') return;
    fetchDivinationStatus()
      .then((res) => setDivStatus(res.status))
      .catch(() => {});
  }, [mode]);
  useEffect(() => {
    refreshDivination();
  }, [refreshDivination]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast, setToast]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (sheet) setSheet(null);
      else if (divinationOpen) setDivinationOpen(false);
      else if (focusNodeId) setFocusNodeId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, divinationOpen, focusNodeId, setSheet, setDivinationOpen, setFocusNodeId]);

  const badgeFor = useCallback(
    (key?: HubHotspot['badgeKey']): string => {
      switch (key) {
        case 'packs':
          return unopened > 0 ? `${unopened} 待开` : '暂无卡包';
        case 'collection':
          return `${collection.unique}/${TOTAL_CARDS}`;
        case 'divination':
          return divStatus
            ? divStatus.threwToday
              ? `今日 · ${resultLabel(divStatus.todayResult)}`
              : '今日未掷'
            : '每日一掷';
        default:
          return '';
      }
    },
    [unopened, collection.unique, divStatus],
  );

  const pinPositionStyle = useCallback(
    (anchor: HubAnchor) => {
      if (projected) return undefined;
      return {
        left: `${cover.offsetX + anchor.u * cover.width}px`,
        top: `${cover.offsetY + anchor.v * cover.height}px`,
      };
    },
    [projected, cover],
  );

  const handleHotspot = (hotspot: HubHotspot) => {
    unlockAudio();
    if (!isHotspotUnlocked(hotspot, unlocks)) {
      setToast('先读对应剧情，这处还会亮起来');
      return;
    }
    playSfx('camera_swoosh');
    setFocusNodeId(focusNodeId === hotspot.id ? null : hotspot.id);
  };

  const handleLantern = (lanternId: string, label: string) => {
    unlockAudio();
    const willLight = !lanternsLit.includes(lanternId);
    toggleLantern(lanternId);
    if (willLight) {
      playSfx('lantern_ignite');
      setToast(`点亮 ${label} · 今日点灯 ${Math.min(3, lanternsLit.length + 1)}/3`);
    } else {
      setToast(`熄灭 ${label}`);
    }
  };

  const focused = stage.hotspots.find((h) => h.id === focusNodeId) ?? null;

  const runFocusAction = (hotspot: HubHotspot) => {
    if (hotspot.action === 'navigate' && hotspot.route) {
      navigate(hotspot.route);
    } else if (hotspot.action === 'open-collection') {
      setSheet('collection');
      setFocusNodeId(null);
    } else if (hotspot.action === 'open-divination') {
      refreshDivination();
      setDivinationOpen(true);
      setFocusNodeId(null);
    }
  };

  const handleScrollTab = (entry: HubScrollEntry) => {
    if (entry.act === 1) {
      setFocusNodeId(null);
      return;
    }
    if (!entry.implemented) {
      setToast('其余四幕灯箱正在制作中，先逛逛第一幕');
      return;
    }
    if (!unlockedActs.includes(entry.act)) {
      setToast(lockedActHint(entry.act));
      return;
    }
    setToast('这一幕灯箱即将开放');
  };

  return (
    <div className="hub-overlay">
      {focusNodeId && !sheet && !divinationOpen && (
        <button
          type="button"
          className="hub-dismiss"
          aria-label="取消聚焦"
          onClick={() => setFocusNodeId(null)}
        />
      )}

      <header className="hub-topbar">
        <div className="hub-topbar-group">
          <button type="button" className="hub-pill" onClick={() => navigate('/play/map')}>
            回地图
          </button>
          <button
            hidden={!projected}
            type="button"
            className="hub-pill"
            onClick={() => {
              unlockAudio();
              setFocusNodeId(null);
              if (revealDone) replayReveal();
              else finishReveal();
            }}
          >
            {revealDone ? '重播展卷' : '跳过展卷'}
          </button>
        </div>
        <div className="hub-topbar-group">
          <span className="hub-chip">今日点灯 {lanternsLit.length}/3</span>
          <span className="hub-chip">待拆卡包 {unopened}</span>
          <button
            type="button"
            className="hub-pill"
            onClick={() => {
              unlockAudio();
              toggleSound();
            }}
            aria-pressed={soundEnabled}
          >
            {soundEnabled ? '音效 开' : '音效 关'}
          </button>
          <button
            type="button"
            className="hub-pill"
            disabled={resolvedQuality === 'low'}
            onClick={() => setQualityOverride(resolvedQuality === 'high' ? 'medium' : 'high')}
          >
            画质 · {resolvedQuality === 'high' ? '高' : resolvedQuality === 'medium' ? '中' : '低'}
          </button>
        </div>
      </header>

      <div className="hub-banner" aria-hidden="true">
        <img
          className="hub-banner-paper"
          src="/assets/story/props/chapter-banner.webp"
          alt=""
          draggable={false}
        />
        <div className="hub-banner-copy">
          <span className="hub-banner-kicker">{actKicker}</span>
          <span className="hub-banner-title">{actTitle}</span>
        </div>
      </div>

      <div key={projected ? 'pins-3d' : 'pins-2d'} className="hub-pins">
        {stage.hotspots.map((hotspot) => {
          const anchor = anchorFor(hotspot.anchor, orientation);
          const unlocked = isHotspotUnlocked(hotspot, unlocks);
          const active = focusNodeId === hotspot.id;
          const badge = badgeFor(hotspot.badgeKey);
          return (
            <button
              key={hotspot.id}
              ref={(el) => registerPin(hotspot.id, el)}
              type="button"
              className={`hub-pin ${projected ? 'is-projected' : ''} ${active ? 'is-active' : ''} ${unlocked ? '' : 'is-locked'}`}
              style={pinPositionStyle(anchor)}
              onClick={() => handleHotspot(hotspot)}
              onMouseEnter={() => setHoveredNodeId(hotspot.id)}
              onMouseLeave={() => setHoveredNodeId(null)}
              onFocus={() => setHoveredNodeId(hotspot.id)}
              onBlur={() => setHoveredNodeId(null)}
              aria-label={`${hotspot.label}${badge ? ` · ${badge}` : ''}`}
              aria-pressed={active}
              data-pin={hotspot.id}
            >
              <span className="hub-pin-seal" aria-hidden="true">
                {hotspot.glyph}
              </span>
              <span className="hub-pin-label">{hotspot.label.split(' · ').pop()}</span>
              {badge && <span className="hub-pin-badge">{badge}</span>}
            </button>
          );
        })}
        {stage.lanterns.map((lantern) => {
          const anchor = anchorFor(lantern.anchor, orientation);
          const lit = lanternsLit.includes(lantern.id);
          return (
            <button
              key={lantern.id}
              ref={(el) => registerPin(lantern.id, el)}
              type="button"
              className={`hub-pin hub-pin-lantern ${projected ? 'is-projected' : ''} ${lit ? 'is-lit' : ''}`}
              style={pinPositionStyle(anchor)}
              onClick={() => handleLantern(lantern.id, lantern.label)}
              aria-label={`${lantern.label} · ${lit ? '已点亮，点击熄灭' : '未点亮，点击点亮'}`}
              aria-pressed={lit}
              data-pin={lantern.id}
            >
              <span className="hub-pin-lantern-core" aria-hidden="true" />
              <span className="hub-pin-lantern-tip" aria-hidden="true">
                {lantern.label}
              </span>
            </button>
          );
        })}
      </div>

      {focused && !sheet && !divinationOpen && (
        <section className="hub-card" role="dialog" aria-label={focused.label}>
          <button
            type="button"
            className="hub-card-close"
            onClick={() => setFocusNodeId(null)}
            aria-label="关闭"
          >
            ×
          </button>
          <div className="hub-card-kicker">{kindLabel(focused.kind)}</div>
          <h2 className="hub-card-title">{focused.label}</h2>
          <p className="hub-card-hint">{focused.hint}</p>
          {badgeFor(focused.badgeKey) && (
            <div className="hub-card-status">{badgeFor(focused.badgeKey)}</div>
          )}
          <div className="hub-card-actions">
            <button type="button" className="hub-btn primary" onClick={() => runFocusAction(focused)}>
              {primaryLabel(focused.kind)}
            </button>
            {focused.action === 'open-collection' && (
              <button
                type="button"
                className="hub-btn ghost"
                onClick={() => navigate('/play/collection')}
              >
                去图鉴页
              </button>
            )}
            {focused.kind === 'divination' && divStatus?.packBoostActive && (
              <span className="hub-card-boost">今日开包 SR+ 10%</span>
            )}
          </div>
        </section>
      )}

      {sheet === 'collection' && (
        <div className="hub-sheet-backdrop" onClick={() => setSheet(null)}>
          <section
            className="hub-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="藏卡阁"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="hub-sheet-head">
              <div>
                <div className="hub-sheet-kicker">檐下卷册</div>
                <h2 className="hub-sheet-title">藏卡阁</h2>
              </div>
              <button
                type="button"
                className="hub-card-close"
                onClick={() => setSheet(null)}
                aria-label="关闭"
              >
                ×
              </button>
            </header>
            <div className="hub-sheet-progress">
              <div className="hub-sheet-progress-bar">
                <span style={{ width: `${Math.min(100, (collection.unique / TOTAL_CARDS) * 100)}%` }} />
              </div>
              <div className="hub-sheet-progress-text">
                已收集 {collection.unique} / {TOTAL_CARDS} 种 · 共 {collection.total} 张
              </div>
            </div>
            {ownedCards.length === 0 ? (
              <div className="hub-sheet-empty">卷册还是空的。先去牌坊灯下拆一包吧。</div>
            ) : (
              <div className="hub-sheet-grid">
                {ownedCards.map(({ cardDefId, count, def }) => (
                  <figure key={cardDefId} className="hub-sheet-card">
                    <img
                      src={cardThumbUrl(def)}
                      alt={def.name}
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                    />
                    <figcaption>
                      <span className="hub-sheet-card-count">×{count}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
            <footer className="hub-sheet-foot">
              <button
                type="button"
                className="hub-btn primary"
                onClick={() => navigate('/play/collection')}
              >
                进入图鉴页
              </button>
              <button type="button" className="hub-btn ghost" onClick={() => setSheet(null)}>
                继续逛灯箱
              </button>
            </footer>
          </section>
        </div>
      )}

      {divinationOpen && (
        <Suspense fallback={null}>
          <DivinationModal
            open={divinationOpen}
            onClose={() => {
              setDivinationOpen(false);
              refreshDivination();
            }}
            onStatusChange={setDivStatus}
          />
        </Suspense>
      )}

      {toast && (
        <div className="hub-toast" role="status">
          {toast}
        </div>
      )}

      <nav className="hub-scroll-tabs" aria-label="五幕长卷">
        {HUB_SCROLL.map((entry) => {
          const active = entry.act === 1;
          const unlocked = entry.implemented && unlockedActs.includes(entry.act);
          return (
            <button
              key={entry.act}
              type="button"
              className={`hub-scroll-tab ${active ? 'is-active' : ''} ${unlocked ? '' : 'is-locked'}`}
              onClick={() => handleScrollTab(entry)}
              aria-current={active ? 'page' : undefined}
              aria-label={`${entry.title}${unlocked ? '' : ' · 未解锁'}`}
            >
              <span className="hub-scroll-tab-act">第{entry.act}幕</span>
              <span className="hub-scroll-tab-name">{entry.landmark}</span>
              {!unlocked && (
                <span className="hub-scroll-tab-lock" aria-hidden="true">
                  锁
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
