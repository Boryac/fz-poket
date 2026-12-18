import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CARDS, cardThumbUrl, getCard } from '@/data/cards';
import { classForCard, computeSynergies } from '@/data/synergies';
import { TftArena } from '@/components/battle/TftArena';
import { useGameStore } from '@/store/useGameStore';
import { useBattleStore } from '@/store/useBattleStore';
import { useTftStore } from '@/store/useTftStore';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { IconArrowLeft, IconShield } from '@/components/ui/Icons';
import { BattleLeaderboardDrawer } from '@/components/battle/BattleLeaderboardDrawer';
import { BattleLoadoutBuilder } from '@/components/battle/BattleLoadoutBuilder';
import { AugmentPickerModal } from '@/components/battle/AugmentPickerModal';
import {
  BannerAnnouncer,
  EliminatedStrike,
  ScoreBreakdownFloater,
  ScreenImpactOverlay,
  StreakBadge,
  VictoryConfetti,
  emitBanner,
  emitScreenImpact,
} from '@/components/battle/BattleFxLayer';
import { BattleVfxCanvas, emitBattleVfx } from '@/components/battle/BattleVfxCanvas';
import { battleSfx } from '@/components/battle/battleSfx';
import {
  SPRING_CEREMONY,
  SPRING_UI,
  battleHaptic,
  cardFlipVariants,
  phaseVariants,
  usePrefersReducedMotion,
} from '@/components/battle/battleMotion';
import type { CardDef, Rarity, UserCard } from '@/types';
import type { BattleCharacter, BattleConfig, BattleRoomSnapshot, BattleResultView, BattleStakeRarity } from '@/api/battle';
import '../styles/battle.css';

const CHARACTER_ART: Record<string, string> = {
  rongrong: '/assets/battle/characters/rongrong.webp',
  xiaofang: '/assets/battle/characters/xiaofang.webp',
  xiangxiang: '/assets/battle/characters/xiangxiang.webp',
  qiqi: '/assets/battle/characters/qiqi.webp',
  yuwan: '/assets/battle/characters/yuwan.webp',
  fufu: '/assets/battle/characters/fufu.webp',
};

const DEFAULT_CHARACTERS: BattleCharacter[] = [
  { id: 'rongrong', name: '榕榕', category: 'history', categoryLabel: '历史' },
  { id: 'xiaofang', name: '小坊', category: 'figures', categoryLabel: '人物' },
  { id: 'xiangxiang', name: '巷巷', category: 'landmarks', categoryLabel: '地标' },
  { id: 'qiqi', name: '漆漆', category: 'heritage', categoryLabel: '非遗' },
  { id: 'yuwan', name: '鱼丸', category: 'food', categoryLabel: '美食' },
  { id: 'fufu', name: '福福', category: 'folk', categoryLabel: '民俗' },
];

const STAKE_TABS: BattleStakeRarity[] = ['SSR', 'SR', 'R', 'N'];

function characterArt(id: string): string {
  return CHARACTER_ART[id] ?? CHARACTER_ART.rongrong;
}

function useBattleClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function useBattleOrientation(): 'portrait' | 'landscape' {
  const [mode, setMode] = useState<'portrait' | 'landscape'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-aspect-ratio: 4/3)').matches ? 'landscape' : 'portrait',
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-aspect-ratio: 4/3)');
    const update = () => setMode(mq.matches ? 'landscape' : 'portrait');
    mq.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      mq.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return mode;
}

/** 每卡副本数：bootstrap/collection 均为「每卡一条 + count」口径，按卡累加。 */
export function ownedCountMap(cards: UserCard[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    counts.set(card.cardDefId, (counts.get(card.cardDefId) ?? 0) + (card.count ?? 1));
  }
  return counts;
}

function stakeRequired(config: BattleConfig | null, rarity: BattleStakeRarity): number {
  return config?.stakeRules.find((rule) => rule.rarity === rarity)?.copies ?? 1;
}

export type BattleBackAction = 'cancel-queue' | 'confirm-forfeit' | 'reset-and-map' | 'to-map';

/** 返回按钮的状态机分派（纯函数，便于单测）。对局中返回一律走二次确认。 */
export function resolveBattleBack(phase: string): BattleBackAction {
  if (phase === 'queue') return 'cancel-queue';
  if (phase === 'matched' || phase === 'playing' || phase === 'roundEnd') return 'confirm-forfeit';
  if (phase === 'result') return 'reset-and-map';
  return 'to-map';
}

/** 注数：赌注价值以 draws（抽取张数口径）表达，不维护独立 units 字段。 */
function stakeUnits(config: BattleConfig | null, rarity: BattleStakeRarity): number {
  return config?.stakeRules.find((rule) => rule.rarity === rarity)?.draws ?? 1;
}

export default function BattlePage() {
  const navigate = useNavigate();
  const account = useGameStore((s) => s.account);
  const cards = useGameStore((s) => s.cards);
  const reloadData = useGameStore((s) => s.reloadData);
  const orientation = useBattleOrientation();
  const clock = useBattleClock();
  const reduced = usePrefersReducedMotion();
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [battleMode, setBattleMode] = useState<'1v1' | 'tft'>('1v1');

  const config = useBattleStore((s) => s.config);
  const configError = useBattleStore((s) => s.configError);
  const phase = useBattleStore((s) => s.phase);
  const room = useBattleStore((s) => s.room);
  const result = useBattleStore((s) => s.result);
  const rematch = useBattleStore((s) => s.rematch);
  const matchNotice = useBattleStore((s) => s.matchNotice);
  const error = useBattleStore((s) => s.error);
  const connected = useBattleStore((s) => s.connected);
  const serverOffset = useBattleStore((s) => s.serverOffset);
  const loadConfig = useBattleStore((s) => s.loadConfig);
  const loadLoadout = useBattleStore((s) => s.loadLoadout);
  const connect = useBattleStore((s) => s.connect);
  const disconnect = useBattleStore((s) => s.disconnect);
  const cancelQueue = useBattleStore((s) => s.cancelQueue);
  const forfeitAndReturn = useBattleStore((s) => s.forfeitAndReturn);
  const sendRematch = useBattleStore((s) => s.sendRematch);
  const resetToPrep = useBattleStore((s) => s.resetToPrep);
  const tftLobby = useTftStore((s) => s.lobby);
  const tftQueue = useTftStore((s) => s.queue);

  const inActive1v1 = phase === 'matched' || phase === 'playing' || phase === 'roundEnd' || phase === 'augment';
  const inActiveTft = battleMode === 'tft' && Boolean(tftLobby && !tftLobby.finished && !tftLobby.me?.eliminated);
  const isLockedInBattle = inActive1v1 || inActiveTft;

  useEffect(() => {
    if (!account?.authenticated) return;
    void loadConfig();
    void loadLoadout();
    connect();
    return () => {
      if (useBattleStore.getState().phase === 'result') {
        useBattleStore.getState().resetToPrep();
      }
      const tl = useTftStore.getState().lobby;
      if (tl && (tl.finished || tl.me?.eliminated)) {
        useTftStore.getState().leaveFinished();
      }
      disconnect();
    };
  }, [account?.authenticated, connect, disconnect, loadConfig, loadLoadout]);

  useEffect(() => {
    if (!result) return;
    void reloadData();
  }, [result, reloadData]);

  useEffect(() => {
    if (!matchNotice) return;
    const t = window.setTimeout(() => {
      useBattleStore.setState({ matchNotice: null });
    }, 3500);
    return () => window.clearTimeout(t);
  }, [matchNotice]);

  useEffect(() => {
    if (!isLockedInBattle) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [isLockedInBattle]);

  const counts = useMemo(() => ownedCountMap(cards), [cards]);
  const serverNow = clock + serverOffset;
  const characters = config?.characters?.length ? config.characters : DEFAULT_CHARACTERS;
  const phaseAnim = phaseVariants(reduced);

  const handleBack = () => {
    if (isLockedInBattle) {
      battleHaptic.wrong();
      useBattleStore.setState({ matchNotice: '对局进行中，请先完赛或点击「弃权」' });
      return;
    }
    if (battleMode === 'tft') {
      if (tftQueue) {
        void useTftStore.getState().cancelQueue();
        return;
      }
      if (tftLobby && (tftLobby.finished || tftLobby.me?.eliminated)) {
        useTftStore.getState().leaveFinished();
      }
      navigate('/play/map');
      return;
    }
    switch (resolveBattleBack(phase)) {
      case 'cancel-queue':
        void cancelQueue();
        return;
      case 'confirm-forfeit':
        setLeaveConfirm(true);
        return;
      case 'reset-and-map':
        resetToPrep();
        navigate('/play/map');
        return;
      default:
        navigate('/play/map');
        return;
    }
  };

  if (!account?.authenticated) {
    return (
      <div className={`battle-page orientation-${orientation}`}>
        <div className="battle-glass-card battle-login">
          <IconShield size={40} />
          <h1>先登录，再来对局</h1>
          <Link to="/play/login?return=/play/battle" className="battle-primary-btn">去登录</Link>
          <button type="button" className="battle-text-btn" onClick={() => navigate('/play/map')}>先逛逛</button>
        </div>
      </div>
    );
  }

  if (configError) {
    return (
      <div className={`battle-page orientation-${orientation}`}>
        <div className="battle-glass-card battle-login">
          <IconShield size={40} />
          <h1>对战服务没准备好</h1>
          <p>{configError}</p>
          <button type="button" className="battle-primary-btn" onClick={() => void loadConfig()}>重新加载</button>
          <button type="button" className="battle-text-btn" onClick={() => navigate('/play/map')}>回地图</button>
        </div>
      </div>
    );
  }

  const stageKey =
    phase === 'prep'
      ? 'prep'
      : phase === 'queue'
        ? 'queue'
        : phase === 'result'
          ? 'result'
          : 'room';

  return (
    <div className={`battle-page orientation-${orientation}`}>
      <BattleVfxCanvas />
      <ScreenImpactOverlay />
      <BannerAnnouncer />
      <div className="battle-stage">
        <BattleTopbar
          phase={phase}
          connected={connected}
          locked={isLockedInBattle}
          onBack={handleBack}
          onForfeit={() => setLeaveConfirm(true)}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
        />

        {phase === 'prep' && !tftLobby && !tftQueue && (
          <div className="battle-mode-switcher" role="tablist" aria-label="对战模式">
            <button
              type="button"
              role="tab"
              aria-selected={battleMode === '1v1'}
              className={battleMode === '1v1' ? 'active' : ''}
              onClick={() => setBattleMode('1v1')}
            >
              1v1 经典押卡
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={battleMode === 'tft'}
              className={battleMode === 'tft' ? 'active' : ''}
              onClick={() => setBattleMode('tft')}
            >
              8人 闽都之战
            </button>
          </div>
        )}

        {battleMode === 'tft' && phase === 'prep' ? (
          <TftArena onExit={() => setBattleMode('1v1')} />
        ) : (
        <AnimatePresence mode="wait">
          {stageKey === 'prep' && (
            <motion.div key="prep" className="battle-phase-wrap" variants={phaseAnim} initial="initial" animate="animate" exit="exit">
              <PrepScreen
                orientation={orientation}
                config={config}
                characters={characters}
                counts={counts}
                onJoin={() => void useBattleStore.getState().joinQueue()}
              />
            </motion.div>
          )}
          {stageKey === 'queue' && (
            <motion.div key="queue" className="battle-phase-wrap" variants={phaseAnim} initial="initial" animate="animate" exit="exit">
              <QueueScreen config={config} serverNow={serverNow} onCancel={() => void cancelQueue()} />
            </motion.div>
          )}
          {stageKey === 'room' && room && (
            <motion.div key="room" className="battle-phase-wrap" variants={phaseAnim} initial="initial" animate="animate" exit="exit">
              <BattleScreen orientation={orientation} room={room} config={config} serverNow={serverNow} />
            </motion.div>
          )}
          {stageKey === 'result' && result && (
            <motion.div key="result" className="battle-phase-wrap" variants={phaseAnim} initial="initial" animate="animate" exit="exit">
              <ResultScreen
                result={result}
                rematch={rematch}
                config={config}
                counts={counts}
                serverNow={serverNow}
                onRematch={(act, stake) => void sendRematch(act, stake)}
                onAgain={resetToPrep}
                onHome={() => {
                  resetToPrep();
                  navigate('/play/map');
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>
        )}

        {matchNotice && <div className="battle-toast">{matchNotice}</div>}
        {error && <div className="battle-toast">{error}</div>}
      </div>

      <ForfeitDialog
        open={leaveConfirm}
        onCancel={() => setLeaveConfirm(false)}
        onConfirm={() => {
          setLeaveConfirm(false);
          void forfeitAndReturn();
        }}
      />
      <BattleLeaderboardDrawer open={leaderboardOpen} orientation={orientation} onClose={() => setLeaderboardOpen(false)} />
    </div>
  );
}

function BattleTopbar({
  phase,
  connected,
  locked,
  onBack,
  onForfeit,
  onOpenLeaderboard,
}: {
  phase: string;
  connected: boolean;
  locked: boolean;
  onBack: () => void;
  onForfeit: () => void;
  onOpenLeaderboard: () => void;
}) {
  const inMatch = phase === 'matched' || phase === 'playing' || phase === 'roundEnd' || phase === 'augment';
  const title =
    phase === 'prep'
      ? '赛前准备'
      : phase === 'queue'
        ? '寻找对手'
        : phase === 'augment'
          ? '海克斯强化'
          : phase === 'result'
            ? '对局结算'
            : '答题对战';
  return (
    <header className="battle-topbar">
      <button
        type="button"
        className={`battle-back-pill ${locked ? 'locked' : ''}`}
        aria-label={locked ? '对局进行中禁止返回主页' : '返回'}
        title={locked ? '对局进行中，请先完赛或弃权' : '返回地图'}
        onClick={onBack}
      >
        {locked ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        ) : (
          <IconArrowLeft size={15} />
        )}
        <span>{locked ? '对局中' : '返回'}</span>
      </button>
      <div className="battle-title">{title}</div>
      <div className="battle-topbar-right">
        {phase === 'prep' && (
          <button type="button" className="battle-lb-btn" onClick={onOpenLeaderboard}>
            排行榜
          </button>
        )}
        {inMatch && (
          <button type="button" className="battle-topbar-forfeit" onClick={onForfeit}>
            弃权
          </button>
        )}
        <span className={`battle-live ${connected ? 'online' : ''}`} aria-label={connected ? '已连接' : '连接中'} title={connected ? '已连接' : '连接中'}>
          <span />
        </span>
      </div>
    </header>
  );
}

function PrepScreen({
  orientation,
  config,
  characters,
  counts,
  onJoin,
}: {
  orientation: 'portrait' | 'landscape';
  config: BattleConfig | null;
  characters: BattleCharacter[];
  counts: Map<string, number>;
  onJoin: () => void;
}) {
  const navigate = useNavigate();
  const characterId = useBattleStore((s) => s.characterId);
  const stakeRarity = useBattleStore((s) => s.stakeRarity);
  const stake = useBattleStore((s) => s.stake);
  const setCharacter = useBattleStore((s) => s.setCharacter);
  const setStakeRarity = useBattleStore((s) => s.setStakeRarity);
  const adjustStakeCard = useBattleStore((s) => s.adjustStakeCard);
  const clearStake = useBattleStore((s) => s.clearStake);
  const loadoutCardIds = useBattleStore((s) => s.loadoutCardIds);
  const toggleLoadoutCard = useBattleStore((s) => s.toggleLoadoutCard);
  const clearLoadout = useBattleStore((s) => s.clearLoadout);

  const [portraitStep, setPortraitStep] = useState<'char' | 'loadout' | 'stake'>('char');
  const [landscapeTab, setLandscapeTab] = useState<'pool' | 'stake'>('pool');

  const required = stakeRequired(config, stakeRarity);
  const total = Object.values(stake).reduce((sum, value) => sum + value, 0);
  const units = stakeUnits(config, stakeRarity);
  const list = CARDS.filter((card) => card.rarity === stakeRarity && (counts.get(card.id) ?? 0) > 0);
  const unlockedSet = useMemo(() => new Set(config?.unlockedCharacters ?? []), [config?.unlockedCharacters]);
  const selectedChar = characterId ? characters.find((c) => c.id === characterId) ?? null : null;

  const renderCharPanel = () => (
    <section className="battle-glass-card battle-prep-panel">
      <div className="battle-panel-head">
        <div className="battle-panel-title">
          <span className="battle-step-num">1</span>
          <h2>选择出战伙伴</h2>
        </div>
        <button type="button" className="battle-clear-btn" onClick={() => navigate('/play/shop')}>
          商店兑换
        </button>
      </div>
      <div className="battle-char-grid" data-story-anchor="battle.char">
        <button
          type="button"
          className={`battle-char-card battle-char-none ${characterId === '' ? 'selected' : ''}`}
          aria-pressed={characterId === ''}
          onClick={() => {
            battleHaptic.tap();
            setCharacter('');
          }}
        >
          <div className="battle-char-none-art" aria-hidden>✦</div>
          <span className="battle-char-meta">
            <b>无伙伴</b>
            <small>全题库</small>
          </span>
          {characterId === '' && <span className="battle-check">✓</span>}
        </button>

        {characters.map((character) => {
          const unlocked = unlockedSet.has(character.id);
          const selected = unlocked && character.id === characterId;
          return (
            <button
              key={character.id}
              type="button"
              className={`battle-char-card ${selected ? 'selected' : ''} ${!unlocked ? 'locked' : ''}`}
              aria-pressed={selected}
              onClick={() => {
                battleHaptic.tap();
                if (!unlocked) {
                  navigate('/play/shop');
                  return;
                }
                setCharacter(character.id);
              }}
              title={unlocked ? `${character.name} · ${character.categoryLabel}` : '需先在商店兑换（3600 坊巷尘）'}
            >
              <img src={characterArt(character.id)} alt={character.name} draggable={false} />
              <span className="battle-char-meta">
                <b>{character.name}</b>
                <small>{character.categoryLabel}</small>
              </span>
              {!unlocked && <span className="battle-lock-badge">待兑换</span>}
              {selected && <span className="battle-check">✓</span>}
            </button>
          );
        })}
      </div>
      <p className="battle-char-info">
        {selectedChar
          ? `题库偏向：${selectedChar.categoryLabel}类题目权重提高`
          : '当前模式：全题库均衡出题（可在商店用 3600 尘兑换伙伴）'}
      </p>
    </section>
  );

  const renderStakeBody = () => (
    <>
      <div className="battle-stake-summary">
        <div>
          <small>投入价值</small>
          <strong>{units} <em>注</em></strong>
        </div>
        <span className="battle-summary-div" />
        <div>
          <small>已选卡牌</small>
          <strong>{total} <em>/ {required} 张</em></strong>
        </div>
        <button type="button" className="battle-clear-btn" onClick={clearStake} disabled={total === 0}>
          清空
        </button>
      </div>

      <div className="battle-seg" role="group" aria-label="赌注稀有度" data-story-anchor="battle.stake">
        {STAKE_TABS.map((rarity) => (
          <button
            key={rarity}
            type="button"
            className={stakeRarity === rarity ? 'active' : ''}
            aria-pressed={stakeRarity === rarity}
            onClick={() => {
              battleHaptic.tap();
              setStakeRarity(rarity);
            }}
          >
            {rarity}
          </button>
        ))}
      </div>

      <div className="battle-card-grid">
        {list.map((card) => {
          const owned = counts.get(card.id) ?? 0;
          const selectedCopies = stake[card.id] ?? 0;
          const canAddMore = selectedCopies < owned && total < required;
          return (
            <div
              key={card.id}
              role="button"
              tabIndex={0}
              className={`battle-card-tile ${selectedCopies > 0 ? 'selected' : ''}`}
              onClick={() => {
                battleHaptic.tap();
                adjustStakeCard(card.id, canAddMore ? 1 : selectedCopies > 0 ? -1 : 0, owned, required);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  battleHaptic.tap();
                  adjustStakeCard(card.id, canAddMore ? 1 : selectedCopies > 0 ? -1 : 0, owned, required);
                }
              }}
              title={`${card.name} · 持有 ${owned} 张（可按单张调配）`}
            >
              <img
                src={cardThumbUrl(card)}
                srcSet={`${cardThumbUrl(card)} 360w, ${card.artUrl} 720w`}
                sizes="(min-width: 1024px) 12vw, 25vw"
                alt={card.name}
                loading="lazy"
                decoding="async"
                draggable={false}
              />
              <span className="battle-card-rarity"><RarityBadge rarity={card.rarity} /></span>
              <span className="battle-card-owned">持有 {owned}</span>
              {selectedCopies > 0 && (
                <div className="battle-stake-stepper" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    aria-label={`减少 ${card.name} 赌注`}
                    onClick={() => {
                      battleHaptic.tap();
                      adjustStakeCard(card.id, -1, owned, required);
                    }}
                  >
                    −
                  </button>
                  <span>×{selectedCopies}</span>
                  <button
                    type="button"
                    aria-label={`增加 ${card.name} 赌注`}
                    disabled={!canAddMore}
                    onClick={() => {
                      battleHaptic.tap();
                      adjustStakeCard(card.id, 1, owned, required);
                    }}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && <p className="battle-empty">这个稀有度还没有可用的卡牌</p>}
      </div>

      <p className="battle-stake-warn">对局失败，投入的赌注卡牌将永久销毁。</p>
    </>
  );

  const ctaHint = total === required ? `已投入 ${units} 注 · 胜者获得 ${units === 2 ? '2' : '1'} 张奖励卡` : '请先把赌注凑齐';

  if (orientation === 'landscape') {
    return (
      <main className="battle-prep landscape">
        <div className="battle-prep-col-left">
          {renderCharPanel()}
          <BattleLoadoutBuilder
            ownedCounts={counts}
            loadoutCardIds={loadoutCardIds}
            onToggleCard={toggleLoadoutCard}
            onClear={clearLoadout}
            section="board"
          />
        </div>

        <section className="battle-glass-card battle-prep-col-right">
          <div className="battle-seg" role="tablist" aria-label="右侧配置切换">
            <button
              type="button"
              role="tab"
              aria-selected={landscapeTab === 'pool'}
              className={landscapeTab === 'pool' ? 'active' : ''}
              onClick={() => setLandscapeTab('pool')}
            >
              助战卡池
              <span className="battle-seg-badge">{loadoutCardIds.length}/7</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={landscapeTab === 'stake'}
              className={landscapeTab === 'stake' ? 'active' : ''}
              onClick={() => setLandscapeTab('stake')}
            >
              对战赌注
              <span className="battle-seg-badge">{total}/{required}</span>
            </button>
          </div>

          <div className="battle-prep-right-scroll">
            {landscapeTab === 'pool' ? (
              <BattleLoadoutBuilder
                ownedCounts={counts}
                loadoutCardIds={loadoutCardIds}
                onToggleCard={toggleLoadoutCard}
                onClear={clearLoadout}
                section="pool"
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{renderStakeBody()}</div>
            )}
          </div>
        </section>

        <footer className="battle-glass-card battle-prep-cta-bar">
          <p>{selectedChar?.name ?? '全题库'} · 助战 {loadoutCardIds.length}/7 · {ctaHint}</p>
          <button
            type="button"
            className="battle-primary-btn"
            disabled={total !== required}
            onClick={() => {
              battleHaptic.accent();
              onJoin();
            }}
          >
            确认并开始匹配
          </button>
        </footer>
      </main>
    );
  }

  return (
    <main className="battle-prep portrait">
      <div className="battle-prep-summary-strip">
        <div className="battle-prep-summary-char">
          {selectedChar ? (
            <img src={characterArt(selectedChar.id)} alt={selectedChar.name} draggable={false} />
          ) : (
            <span className="battle-summary-none-dot" aria-hidden>✦</span>
          )}
          <div>
            <b>{selectedChar?.name ?? '全题库'}</b>
            <small>{selectedChar ? `${selectedChar.categoryLabel}题库加成` : '无伙伴 · 均衡出题'}</small>
          </div>
        </div>
        <div className="battle-prep-summary-metrics">
          <span>阵型 <b>{loadoutCardIds.length}</b><em>/7</em></span>
          <span>赌注 <b>{total}</b><em>/{required}</em></span>
        </div>
      </div>

      <div className="battle-seg" role="tablist" aria-label="备战步骤">
        <button
          type="button"
          role="tab"
          aria-selected={portraitStep === 'char'}
          className={portraitStep === 'char' ? 'active' : ''}
          onClick={() => setPortraitStep('char')}
        >
          1 伙伴
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={portraitStep === 'loadout'}
          className={portraitStep === 'loadout' ? 'active' : ''}
          onClick={() => setPortraitStep('loadout')}
        >
          2 阵型
          <span className="battle-seg-badge">{loadoutCardIds.length}/5</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={portraitStep === 'stake'}
          className={portraitStep === 'stake' ? 'active' : ''}
          onClick={() => setPortraitStep('stake')}
        >
          3 赌注
          <span className="battle-seg-badge">{total}/{required}</span>
        </button>
      </div>

      <div className="battle-prep-body">
        {portraitStep === 'char' && renderCharPanel()}
        {portraitStep === 'loadout' && (
          <BattleLoadoutBuilder
            ownedCounts={counts}
            loadoutCardIds={loadoutCardIds}
            onToggleCard={toggleLoadoutCard}
            onClear={clearLoadout}
          />
        )}
        {portraitStep === 'stake' && (
          <section className="battle-glass-card battle-prep-panel">
            <div className="battle-panel-head">
              <div className="battle-panel-title">
                <span className="battle-step-num">3</span>
                <h2>选择对战赌注</h2>
              </div>
            </div>
            {renderStakeBody()}
          </section>
        )}
      </div>

      <div className="battle-prep-cta">
        <button
          type="button"
          className="battle-primary-btn"
          disabled={total !== required}
          onClick={() => {
            battleHaptic.accent();
            onJoin();
          }}
        >
          确认并开始匹配
        </button>
        <p>{ctaHint}</p>
      </div>
    </main>
  );
}

export function queueTiming(now: number, enteredAt: number, since?: number) {
  // 入队响应可能先于 SSE，且客户端时钟可能落后于服务端。
  const start = since && Number.isFinite(since) && since > 0 ? Math.min(since, enteredAt) : enteredAt;
  const elapsed = Math.max(0, now - start);
  return { wait: Math.floor(elapsed / 1000), aiProgress: Math.min(100, elapsed / 300) };
}

function QueueScreen({ config, serverNow, onCancel }: { config: BattleConfig | null; serverNow: number; onCancel: () => void }) {
  const queue = useBattleStore((s) => s.queue);
  const characterId = useBattleStore((s) => s.characterId);
  const stake = useBattleStore((s) => s.stake);
  const loadoutCardIds = useBattleStore((s) => s.loadoutCardIds);

  const [enteredAt] = useState(() => serverNow);
  const { wait, aiProgress } = queueTiming(serverNow, enteredAt, queue?.since);
  const character = config?.characters.find((item) => item.id === characterId) ?? DEFAULT_CHARACTERS.find((item) => item.id === characterId);
  const total = Object.values(stake).reduce((sum, value) => sum + value, 0);

  const activeSynergies = useMemo(() => {
    const cards = loadoutCardIds.map((id) => getCard(id)).filter((c): c is NonNullable<typeof c> => !!c);
    return computeSynergies(cards.map((c) => [...(c.tags ?? []), classForCard(c.id, c.tags ?? [])])).filter(
      (s) => s.level > 0,
    );
  }, [loadoutCardIds]);

  return (
    <main className="battle-queue">
      <section className="battle-glass-card battle-queue-card">
        <div className="battle-queue-visual">
          <div className="battle-queue-avatar">
            <span className="battle-queue-radar" aria-hidden />
            <span className="battle-queue-ring" aria-hidden />
            {characterId ? (
              <img src={characterArt(characterId)} alt={character?.name ?? '伙伴'} draggable={false} />
            ) : (
              <span className="battle-avatar-none queue" aria-label="全题库">✦</span>
            )}
          </div>
          <div className="battle-queue-wait">{wait}s</div>
        </div>

        <div className="battle-queue-info">
          <h1>正在寻找对手</h1>
          <div className="battle-queue-ai-bar">
            <div className="battle-queue-ai-track" role="progressbar" aria-label="等待对手" aria-valuenow={Math.floor(aiProgress)}><i style={{ width: `${aiProgress}%` }} /></div>
            <small>{wait >= 30 ? '正在为你安排 AI 陪练…' : `30 秒内暂无玩家将自动安排 AI 陪练 (${Math.max(0, 30 - wait)}s)`}</small>
          </div>
          <div className="battle-queue-summary">
            <span className="battle-queue-chip">
              {characterId ? `${character?.name ?? '伙伴'} · ${character?.categoryLabel ?? '综合'}` : '全题库 · 无伙伴'}
            </span>
            <span className="battle-queue-chip">赌注 {total} 张</span>
            {activeSynergies.map((s) => (
              <span key={s.meta.id} className="battle-queue-chip">{s.meta.name}·{s.level}</span>
            ))}
          </div>
          <button type="button" className="battle-text-btn" onClick={onCancel}>取消匹配</button>
        </div>
      </section>
    </main>
  );
}

function BattleScreen({
  orientation,
  room,
  config,
  serverNow,
}: {
  orientation: 'portrait' | 'landscape';
  room: BattleRoomSnapshot;
  config: BattleConfig | null;
  serverNow: number;
}) {
  const selectedOption = useBattleStore((s) => s.selectedOption);
  const answer = useBattleStore((s) => s.answer);
  const reduced = usePrefersReducedMotion();

  const me = room.players[room.you];
  const opponent = room.players[room.you === 0 ? 1 : 0];
  const current = room.current;
  const isMyTurn = current?.turnPlayerId === me.playerId;
  const revealed = current?.correct !== undefined;
  const durationSec = current?.durationSec ?? config?.questionSeconds ?? 15;
  const remaining = current && !revealed && room.deadline ? Math.max(0, (room.deadline - serverNow) / 1000) : 0;
  const totalQuestions = config?.questionsPerPlayer ?? 10;
  const lastRound = room.roundScores?.[room.roundScores.length - 1];
  const roundWinner =
    lastRound && lastRound.scores[0] !== lastRound.scores[1]
      ? room.players[lastRound.scores[0] > lastRound.scores[1] ? 0 : 1]
      : null;
  const nextIn = room.nextAt ? Math.max(0, room.nextAt - serverNow) : 0;

  // 触发触觉、音效与高张力特效：答对连击 / 答错震动 / 传送门开局
  const portalShownRef = useRef<string | null>(null);
  useEffect(() => {
    if (!room.portal || portalShownRef.current === room.matchId) return;
    portalShownRef.current = room.matchId;
    emitBanner({ title: `传送门 · ${room.portal.name}`, sub: room.portal.desc, tone: 'jade' });
  }, [room.matchId, room.portal]);

  const turnNotifiedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!current || revealed || !isMyTurn) return;
    const key = `${current.id}:${current.index}:${current.turnPlayerId}`;
    if (turnNotifiedRef.current === key) return;
    turnNotifiedRef.current = key;
    emitBanner({ title: '轮到你作答！', sub: '请抓紧时间选择答案', tone: 'jade' });
    battleSfx.turnStart();
    battleHaptic.tap();
  }, [current, revealed, isMyTurn]);

  const lastRevealedIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!current || !revealed) return;
    const key = `${current.id}-${current.index}`;
    if (lastRevealedIdRef.current === key) return;
    lastRevealedIdRef.current = key;
    if (current.turnPlayerId === me.playerId) {
      if (current.correct) {
        battleHaptic.correct();
        const streak = me.streak ?? 1;
        battleSfx.correct(streak);
        if (streak >= 2) {
          emitBattleVfx({ type: 'comboBurst', level: streak, prismatic: streak >= 4 });
          emitScreenImpact('flash-gold');
        }
      } else {
        battleHaptic.wrong();
        battleSfx.wrong();
        emitBattleVfx({ type: 'damageSlash', heavy: false });
        emitScreenImpact('flash-red');
        emitScreenImpact('shake-sm');
      }
    }
  }, [current, revealed, me.playerId, me.streak]);

  const lowTimerTriggeredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!current || revealed || !isMyTurn || remaining > 3 || remaining <= 0) return;
    const key = `${current.id}-${current.index}`;
    if (lowTimerTriggeredRef.current === key) return;
    lowTimerTriggeredRef.current = key;
    battleHaptic.urgent();
  }, [current, revealed, isMyTurn, remaining]);

  const event = current?.event;
  const isDouble = event?.type === 'double_score' && !event.negatedBySynergy;
  const isRush = event?.type === 'rush_clock' && !event.negatedBySynergy;
  const blurThreshold = durationSec - 3.5;
  const isBlurActive =
    !revealed &&
    ((event?.type === 'blur_options' && !event.negatedBySynergy) || Boolean(current?.sabotaged)) &&
    remaining > blurThreshold;
  const blurProgressPct = isBlurActive ? Math.max(0, Math.min(100, ((remaining - blurThreshold) / 3.5) * 100)) : 0;

  const breakdownText = current?.scoreBreakdown?.join(' ') ?? '';

  const renderHudPills = () =>
    me.activeSynergies?.length || me.augments?.length ? (
      <div className="battle-hud-pills">
        {me.activeSynergies?.map((s) => {
          const hit = revealed && breakdownText.includes(s.name.slice(0, 2));
          return (
            <span key={s.id} className={`battle-hud-pill synergy ${hit ? 'triggered' : ''}`} title={s.desc}>
              {s.name}·{s.level}
            </span>
          );
        })}
        {me.augments?.map((a) => (
          <span key={a.id} className={`battle-hud-pill augment ${a.tier}`} title={a.desc}>
            {a.name}
          </span>
        ))}
      </div>
    ) : null;

  const renderEventBanner = () =>
    event ? (
      <motion.div
        key={`${current?.id}-event`}
        initial={reduced ? false : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={SPRING_UI}
        className={`battle-event-banner ${event.polarity} ${event.negatedBySynergy ? 'negated' : ''}`}
      >
        <strong>{event.name}</strong>
        <span>{event.negatedBySynergy ? '已被「禅韵古刹/逢凶化吉」免疫！' : event.desc}</span>
      </motion.div>
    ) : null;

  const renderQuestionCard = () =>
    current ? (
      <AnimatePresence mode="wait">
        <motion.section
          key={current.id}
          initial={reduced ? false : { opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduced ? undefined : { opacity: 0, x: 14 }}
          transition={{ duration: 0.18 }}
          className={`battle-glass-card battle-question-card ${isMyTurn && !revealed ? 'my-turn' : !revealed ? 'opp-turn' : ''} ${isDouble ? 'fx-double' : ''} ${isRush ? 'fx-rush' : ''}`}
        >
          <div className="battle-question-meta">
            <div className="battle-question-meta-left">
              <span className={`tft-turn-pill ${isMyTurn && !revealed ? 'mine' : revealed ? 'done' : 'opp'}`}>
                {revealed ? (current.correct ? '✓ 回答正确' : '✕ 已揭晓') : isMyTurn ? '⚡ 你的回合' : '⏳ 对手回合'}
              </span>
              <span className="battle-category">{current.categoryLabel}</span>
              {isDouble && <span className="battle-double-badge">×2 鸿运</span>}
            </div>
            <span>第 {current.index + 1} 题</span>
          </div>

          {isBlurActive && (
            <div className="battle-blur-meter" title="雾里看花即将显形">
              <i style={{ width: `${blurProgressPct}%` }} />
            </div>
          )}

          <h2>{current.stem}</h2>

          <div className="battle-options">
            {current.options.map((option, index) => {
              const eliminated =
                current.eliminated?.includes(index) || event?.eliminatedOptions?.includes(index);
              const vanished =
                !revealed &&
                event?.type === 'option_vanish' &&
                !event.negatedBySynergy &&
                event.hiddenOption === index;
              const classes = ['battle-opt'];
              if (selectedOption === index) classes.push('selected');
              if (eliminated) classes.push('eliminated');
              if (vanished) classes.push('vanished');
              if (isBlurActive) classes.push('blurred');
              if (revealed && current.correctIndex === index) classes.push('correct');
              if (revealed && current.selected === index && current.correct === false && current.correctIndex !== index) {
                classes.push('wrong');
              }

              return (
                <button
                  key={`${current.id}-${index}`}
                  type="button"
                  className={classes.join(' ')}
                  disabled={!isMyTurn || revealed || selectedOption !== null || !!eliminated}
                  onClick={() => {
                    battleHaptic.tap();
                    void answer(index);
                  }}
                >
                  <span className="battle-opt-letter">{String.fromCharCode(65 + index)}</span>
                  <span className="battle-opt-text">{vanished ? '迷雾遮蔽 · 可盲选' : option}</span>
                  <EliminatedStrike active={!!eliminated} />
                </button>
              );
            })}
          </div>
        </motion.section>
      </AnimatePresence>
    ) : null;

  const renderTurnBanner = () =>
    current ? (
      <div className={`battle-turn-banner ${isMyTurn && !revealed ? 'mine' : ''}`}>
        {revealed
          ? current.scoreBreakdown?.length
            ? current.scoreBreakdown.join(' · ')
            : current.correct
              ? '回答正确 · +10'
              : current.selected === undefined
                ? '时间到 · 未作答'
                : '回答错误'
          : isMyTurn
            ? '当前轮到你答题 · 请尽快作答'
            : '等待对手作答…'}
      </div>
    ) : null;

  const renderSkills = () => {
    const canAct = isMyTurn && !revealed;
    const hasBreak = canAct && (me.breakCharges ?? 0) > 0;
    const hasSwap = canAct && (me.swapCharges ?? 0) > 0;
    const hasWager = canAct && (me.wagerCharges ?? 0) > 0 && !current?.usedWager;
    const hasSabotage = !revealed && (me.sabotageCharges ?? 0) > 0;
    if (!hasBreak && !hasSwap && !hasWager && !hasSabotage) return null;
    return (
      <div className="battle-skill-bar">
        {hasBreak && (
          <button
            type="button"
            className="battle-skill-btn"
            onClick={() => {
              battleHaptic.accent();
              emitBattleVfx({ type: 'skillCast', skill: 'break' });
              battleSfx.skill('break');
              void useBattleStore.getState().useSkill('break');
            }}
          >
            破局排错 ×{me.breakCharges}
          </button>
        )}
        {hasSwap && (
          <button
            type="button"
            className="battle-skill-btn swap"
            onClick={() => {
              battleHaptic.accent();
              emitBattleVfx({ type: 'skillCast', skill: 'swap' });
              battleSfx.skill('swap');
              void useBattleStore.getState().useSkill('swap');
            }}
          >
            移花换题 ×{me.swapCharges}
          </button>
        )}
        {hasWager && (
          <button
            type="button"
            className="battle-skill-btn wager"
            onClick={() => {
              battleHaptic.accent();
              emitBattleVfx({ type: 'skillCast', skill: 'wager' });
              emitScreenImpact('flash-gold');
              battleSfx.skill('wager');
              void useBattleStore.getState().useSkill('wager');
            }}
          >
            加注×1.6 ({me.wagerCharges})
          </button>
        )}
        {hasSabotage && (
          <button
            type="button"
            className="battle-skill-btn sabotage"
            onClick={() => {
              battleHaptic.accent();
              emitBattleVfx({ type: 'skillCast', skill: 'sabotage' });
              emitScreenImpact('flash-violet');
              battleSfx.skill('sabotage');
              void useBattleStore.getState().useSkill('sabotage');
            }}
          >
            墨雾干扰 ×{me.sabotageCharges}
          </button>
        )}
      </div>
    );
  };

  return (
    <main className="battle-main">
      <div className="battle-round-line">
        <span>第 {room.round} / {room.maxRounds} 轮</span>
        {room.portal && <span className="battle-portal-badge" title={room.portal.desc}>城邦：{room.portal.name}</span>}
        <span>{current ? `第 ${current.index + 1} / ${totalQuestions * 2} 题` : '准备中'}</span>
      </div>

      <section className="battle-glass-card battle-versus" aria-label="对战比分">
        <PlayerBadge player={me} active={!!isMyTurn} side="me" />
        <div className="battle-score">
          {revealed && current && (
            <ScoreBreakdownFloater
              breakdown={current.scoreBreakdown}
              pointsDelta={current.pointsDelta}
              questionKey={`${current.id}-${current.index}`}
            />
          )}
          <div className="battle-score-nums">
            <span>{me.score}</span>
            <i>:</i>
            <span>{opponent.score}</span>
          </div>
          <small>当前积分</small>
        </div>
        <PlayerBadge player={opponent} active={!isMyTurn && room.phase !== 'roundEnd'} side="op" />
      </section>

      {room.phase === 'augment' && room.augment && (
        <div style={{ gridColumn: '1 / -1', gridRow: '2 / 5', display: 'flex', minHeight: 0 }}>
          <AugmentPickerModal
            augment={room.augment}
            remainingSec={room.deadline ? Math.max(0, (room.deadline - serverNow) / 1000) : 12}
            onSelect={(id) => void useBattleStore.getState().selectAugment(id)}
            onReroll={() => void useBattleStore.getState().rerollAugment()}
          />
        </div>
      )}

      {room.phase === 'roundStart' && (
        <section className="battle-glass-card battle-round-card">
          <span className="battle-round-kicker">对局开始</span>
          <h2>{me.name} <em>VS</em> {opponent.name}</h2>
          <p>{room.firstPlayerId === me.playerId ? '本局你先手' : '对手先手'}</p>
          <strong>{Math.max(0, Math.ceil(nextIn / 1000))}</strong>
        </section>
      )}

      {(room.phase === 'question' || room.phase === 'reveal') && current && (
        orientation === 'landscape' ? (
          <>
            <div className="battle-event-slot">{renderEventBanner()}</div>
            {renderQuestionCard()}
            <div className="battle-bottom-left">
              {renderTurnBanner()}
              {renderSkills()}
            </div>
            <aside className="battle-side-panel">
              <div className="battle-glass-card battle-progress">
                <ProgressBar label={me.name} answered={me.answered} total={totalQuestions} />
                <ProgressBar label={opponent.name} answered={opponent.answered} total={totalQuestions} />
              </div>
              <div className="battle-glass-card battle-timer-box">
                <TimerRing remaining={remaining} total={durationSec} />
                {renderHudPills()}
              </div>
            </aside>
          </>
        ) : (
          <>
            <div className="battle-progress">
              <ProgressBar label={me.name} answered={me.answered} total={totalQuestions} />
              <ProgressBar label={opponent.name} answered={opponent.answered} total={totalQuestions} />
            </div>
            {renderHudPills()}
            {renderEventBanner()}
            {renderQuestionCard()}
            <div className="battle-bottom-dock">
              <div className="battle-dock-left">
                {renderTurnBanner()}
                {renderSkills()}
              </div>
              <TimerRing remaining={remaining} total={durationSec} />
            </div>
          </>
        )
      )}

      {room.phase === 'roundEnd' && (
        <section className="battle-glass-card battle-round-card">
          <span className="battle-round-kicker">第 {room.round} 轮结束</span>
          <h2>{lastRound?.scores[0] ?? 0} <em>:</em> {lastRound?.scores[1] ?? 0}</h2>
          <p>
            {roundWinner
              ? `${roundWinner.name} 拿下本轮`
              : room.round >= room.maxRounds
                ? '全部轮次平局 · 赌注原样退回'
                : '平局 · 加赛即将开始'}
          </p>
          <strong>{Math.max(0, Math.ceil(nextIn / 1000))}</strong>
        </section>
      )}

      {room.phase === 'matchEnd' && (
        <section className="battle-glass-card battle-round-card">
          <span className="battle-round-kicker">结算中</span>
          <h2>正在核对本局结果</h2>
        </section>
      )}
    </main>
  );
}

function PlayerBadge({
  player,
  active,
  side,
}: {
  player: BattleRoomSnapshot['players'][number];
  active: boolean;
  side: 'me' | 'op';
}) {
  return (
    <div className={`battle-player ${active ? 'active' : ''} ${side}`}>
      <div className="battle-avatar">
        {player.characterId ? (
          <img src={characterArt(player.characterId)} alt={player.name} draggable={false} />
        ) : (
          <span className="battle-avatar-none" aria-label="全题库">✦</span>
        )}
      </div>
      <div className="battle-player-meta">
        <div className="battle-player-name">
          {side === 'me' ? '我方' : '对手'} · {player.name}
          {active && <span className={`battle-turn-tag ${side === 'op' ? 'opp' : ''}`}>作答中</span>}
        </div>
        <div className="battle-player-role">
          {player.characterId ? `${player.characterName} · ${player.categoryLabel}` : (player.categoryLabel || '全题库')}
        </div>
        <StreakBadge streak={player.streak} />
      </div>
    </div>
  );
}

function ProgressBar({ label, answered, total }: { label: string; answered: number; total: number }) {
  return (
    <div className="battle-progress-row">
      <span style={{ maxWidth: 64, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <div><i style={{ width: `${Math.min(100, (answered / total) * 100)}%` }} /></div>
      <em>{answered}/{total}</em>
    </div>
  );
}

function TimerRing({ remaining, total }: { remaining: number; total: number }) {
  const size = 84;
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = Math.max(0, Math.min(1, remaining / Math.max(1, total)));
  const low = remaining <= 3;
  return (
    <div className={`battle-timer ${low ? 'low' : ''}`} aria-label={`剩余 ${remaining.toFixed(1)} 秒`}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle className="battle-ring-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
        <circle
          className="battle-ring-progress"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          style={{ strokeDasharray: circumference, strokeDashoffset: circumference * (1 - fraction) }}
        />
      </svg>
      <span>{remaining.toFixed(1)}<small>s</small></span>
    </div>
  );
}

export function rematchRemainingSec(deadline: number | undefined, serverNow: number): number {
  if (!deadline) return 0;
  return Math.max(0, Math.ceil((deadline - serverNow) / 1000));
}

export function rematchClosedText(reason?: string): string {
  switch (reason) {
    case 'declined':
      return '对方拒绝了再战，即将返回准备页';
    case 'timeout':
      return '再战邀请已超时，即将返回准备页';
    case 'left':
      return '对方已离开结算页，即将返回准备页';
    case 'invalid_stake':
      return '赌注卡牌不足，即将返回准备页';
    default:
      return '再战已结束，即将返回准备页';
  }
}

/** 结算页文案：按对局结果返回标记与说明（纯函数，便于单测）。 */
export function resultCopy(outcome: BattleResultView['outcome']): { mark: string; sub: string; cls: string } {
  switch (outcome) {
    case 'win':
      return { mark: '胜利', sub: '你从全图鉴中抽到了这些卡牌', cls: 'win' };
    case 'lose':
      return { mark: '惜败', sub: '这局的赌注卡牌已经消失', cls: 'lose' };
    case 'draw':
      return { mark: '平局', sub: '三轮平局，双方赌注原样退回', cls: 'draw' };
    case 'abandoned':
      return { mark: '对局异常', sub: '结算服务异常，对局已放弃，赌注已退回', cls: 'abandoned' };
    default:
      return { mark: '已取消', sub: '对局已取消，赌注已退回', cls: '' };
  }
}

function ResultScreen({
  result,
  rematch,
  config,
  counts,
  serverNow,
  onRematch,
  onAgain,
  onHome,
}: {
  result: BattleResultView;
  rematch: import('@/api/battle').BattleRematchView | null;
  config: BattleConfig | null;
  counts: Map<string, number>;
  serverNow: number;
  onRematch: (action: 'invite' | 'accept' | 'decline' | 'confirm', stake?: import('@/api/battle').BattleStakeCard[]) => void;
  onAgain: () => void;
  onHome: () => void;
}) {
  const navigate = useNavigate();
  const reduced = usePrefersReducedMotion();
  const copy = resultCopy(result.outcome);
  const win = result.outcome === 'win';
  const lose = result.outcome === 'lose';
  const flipVars = cardFlipVariants(reduced);
  const remainSec = rematchRemainingSec(rematch?.deadline, serverNow);

  // Rematch stake picker state
  const [rmRarity, setRmRarity] = useState<BattleStakeRarity>('SR');
  const [rmStake, setRmStake] = useState<Record<string, number>>({});

  useEffect(() => {
    if (rematch?.state !== 'stake') return;
    const pre = rematch.prefillStake ?? [];
    if (pre.length === 0) return;
    const firstDef = getCard(pre[0].cardDefId);
    const rar = (firstDef?.rarity as BattleStakeRarity) || 'SR';
    setRmRarity(rar);
    const next: Record<string, number> = {};
    let valid = true;
    for (const item of pre) {
      if ((counts.get(item.cardDefId) ?? 0) < item.copies) {
        valid = false;
        break;
      }
      next[item.cardDefId] = item.copies;
    }
    setRmStake(valid ? next : {});
  }, [rematch?.state, rematch?.matchId, rematch?.prefillStake, counts]);

  useEffect(() => {
    if (rematch?.state !== 'closed') return;
    const t = window.setTimeout(() => {
      onAgain();
    }, 1500);
    return () => window.clearTimeout(t);
  }, [rematch?.state, onAgain]);

  useEffect(() => {
    if (win) battleHaptic.victory();
  }, [win]);

  const rmRequired = stakeRequired(config, rmRarity);
  const rmUsed = Object.values(rmStake).reduce((s, v) => s + v, 0);
  const rmCandidates = useMemo(
    () => CARDS.filter((c) => c.rarity === rmRarity && (counts.get(c.id) ?? 0) > 0),
    [rmRarity, counts],
  );

  return (
    <main className="battle-result">
      <div className="battle-result-summary">
        {win && <VictoryConfetti />}
        <motion.div
          className={`battle-result-mark ${copy.cls}`}
          initial={reduced ? false : { scale: 1.45, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={SPRING_CEREMONY}
        >
          {copy.mark}
        </motion.div>
        <p className="battle-result-score">{result.scores[0]} <em>:</em> {result.scores[1]}</p>
        <p className="battle-result-sub">{copy.sub}</p>
        {win && result.rewardBoosted && (
          <div className="battle-boost-pill">连续三日圣杯彩蛋生效 · SR+ 综合概率 +10%</div>
        )}
        <div className="battle-result-rounds">
          {result.rounds.map((round) => (
            <span key={round.round}>第 {round.round} 轮 {round.scores[0]} : {round.scores[1]}</span>
          ))}
        </div>

        {rematch && result.outcome !== 'cancelled' && result.outcome !== 'abandoned' && (
          <div className="battle-rematch-box">
            {rematch.state === 'open' && (
              <div className="battle-rematch-row">
                <button type="button" className="battle-primary-btn" onClick={() => onRematch('invite')}>
                  再战 ({remainSec}s)
                </button>
              </div>
            )}
            {rematch.state === 'invitedByMe' && (
              <div className="battle-rematch-row">
                <span className="battle-rematch-hint">已邀请对手再战，等待回应… ({remainSec}s)</span>
                <button type="button" className="battle-text-btn" onClick={() => onRematch('decline')}>
                  取消
                </button>
              </div>
            )}
            {rematch.state === 'invitedByOpponent' && (
              <div className="battle-rematch-row">
                <span className="battle-rematch-hint">对手「{rematch.opponent.name}」邀请再战 ({remainSec}s)</span>
                <button type="button" className="battle-primary-btn" onClick={() => onRematch('accept')}>
                  接受
                </button>
                <button type="button" className="battle-text-btn" onClick={() => onRematch('decline')}>
                  拒绝
                </button>
              </div>
            )}
            {rematch.state === 'stake' && (
              <div className="battle-rematch-stake">
                <div className="battle-rematch-stake-head">
                  <span>请重选再战赌注 ({remainSec}s)</span>
                  <div className="battle-rematch-rarities">
                    {(['N', 'R', 'SR', 'SSR'] as BattleStakeRarity[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`battle-rarity-pill ${rmRarity === r ? 'is-active' : ''}`}
                        onClick={() => {
                          setRmRarity(r);
                          setRmStake({});
                        }}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="battle-rematch-cards">
                  {rmCandidates.map((c) => {
                    const owned = counts.get(c.id) ?? 0;
                    const chosen = rmStake[c.id] ?? 0;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`battle-rematch-card-chip ${chosen > 0 ? 'is-active' : ''}`}
                        onClick={() => {
                          if (chosen > 0) {
                            const next = { ...rmStake };
                            delete next[c.id];
                            setRmStake(next);
                          } else if (rmUsed < rmRequired) {
                            setRmStake({ ...rmStake, [c.id]: Math.min(owned, rmRequired - rmUsed) });
                          }
                        }}
                      >
                        {c.name} ×{chosen > 0 ? chosen : owned}
                      </button>
                    );
                  })}
                  {rmCandidates.length === 0 && <span className="battle-rematch-hint">该稀有度暂无可用卡牌</span>}
                </div>
                <button
                  type="button"
                  className="battle-primary-btn"
                  disabled={rematch.confirmed || rmUsed !== rmRequired}
                  onClick={() =>
                    onRematch(
                      'confirm',
                      Object.entries(rmStake).map(([cardDefId, copies]) => ({ cardDefId, copies })),
                    )
                  }
                >
                  {rematch.confirmed ? '已确认，等待对手…' : `确认赌注 (${rmUsed}/${rmRequired})`}
                </button>
              </div>
            )}
            {rematch.state === 'closed' && (
              <div className="battle-rematch-hint">{rematchClosedText(rematch.closedReason)}</div>
            )}
          </div>
        )}

        <div className="battle-result-actions">
          <button type="button" className="battle-primary-btn" onClick={onAgain}>返回准备页</button>
          <button type="button" className="battle-text-btn" onClick={onHome}>返回主页</button>
          <button type="button" className="battle-text-btn" onClick={() => navigate('/play/collection')}>回图鉴</button>
        </div>
      </div>

      <div>
        {win && (
          <div className="battle-reward-grid">
            {result.rewards.map((reward, index) => (
              <motion.article
                key={`${reward.cardDefId}-${index}`}
                custom={index}
                variants={flipVars}
                initial="initial"
                animate="animate"
                className="battle-reward-card"
              >
                <img src={reward.artUrl} alt={reward.name} draggable={false} />
                <div>
                  <RarityBadge rarity={reward.rarity as Rarity} />
                  <b>{reward.name}</b>
                  <small>{reward.isNew ? '新卡入册' : '重复卡 · 已累计'}</small>
                </div>
              </motion.article>
            ))}
          </div>
        )}

        {lose && result.lostStake.length > 0 && (
          <div className="battle-lost-row">
            {result.lostStake.map((stake, index) => {
              const def: CardDef | undefined = getCard(stake.cardDefId);
              return (
                <span key={`${stake.cardDefId}-${index}`} className="battle-lost-chip">
                  {def ? <img src={cardThumbUrl(def)} alt={def.name} loading="lazy" decoding="async" draggable={false} /> : null}
                  {def?.name ?? stake.cardDefId} ×{stake.copies}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}

/** 对局中返回的二次确认：明示“认输 + 赌注销毁”，默认焦点在“取消”。 */
function ForfeitDialog({ open, onCancel, onConfirm }: { open: boolean; onCancel: () => void; onConfirm: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  const reduced = usePrefersReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex items-center justify-center px-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="forfeit-dialog-title"
        >
          <div className="absolute inset-0 bg-slate-900/35 backdrop-blur-sm" onClick={onCancel} aria-hidden />
          <motion.div
            className="relative w-full max-w-[360px] rounded-[var(--radius-24)] border border-slate-900/10 bg-white/95 p-6 shadow-[var(--shadow-panel)] backdrop-blur-xl"
            initial={{ opacity: 0, scale: reduced ? 1 : 0.92, y: reduced ? 0 : 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.96, y: reduced ? 0 : 8 }}
            transition={SPRING_UI}
          >
            <h2 id="forfeit-dialog-title" className="font-display text-[17px] font-black" style={{ color: 'var(--ink-900)' }}>
              离开对局？
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>
              离开对局将视为认输，投入的赌注卡牌将被销毁/没收，确定要离开吗？
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                autoFocus
                onClick={onCancel}
                className="flex-1 rounded-full border px-4 py-2.5 text-[13px] font-bold"
                style={{ borderColor: 'var(--line-200)', background: 'var(--surface-50)', color: 'var(--ink-900)' }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="flex-1 rounded-full px-4 py-2.5 text-[13px] font-bold text-white"
                style={{ background: 'var(--danger)' }}
              >
                确认认输
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
