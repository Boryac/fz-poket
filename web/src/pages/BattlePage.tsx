import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CARDS, cardThumbUrl, getCard } from '@/data/cards';
import { useGameStore } from '@/store/useGameStore';
import { useBattleStore } from '@/store/useBattleStore';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { IconArrowLeft, IconShield } from '@/components/ui/Icons';
import { BattleLeaderboardDrawer } from '@/components/battle/BattleLeaderboardDrawer';
import { BattleLoadoutBuilder } from '@/components/battle/BattleLoadoutBuilder';
import { AugmentPickerModal } from '@/components/battle/AugmentPickerModal';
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
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);

  const config = useBattleStore((s) => s.config);
  const configError = useBattleStore((s) => s.configError);
  const phase = useBattleStore((s) => s.phase);
  const room = useBattleStore((s) => s.room);
  const result = useBattleStore((s) => s.result);
  const error = useBattleStore((s) => s.error);
  const connected = useBattleStore((s) => s.connected);
  const serverOffset = useBattleStore((s) => s.serverOffset);
  const loadConfig = useBattleStore((s) => s.loadConfig);
  const loadLoadout = useBattleStore((s) => s.loadLoadout);
  const connect = useBattleStore((s) => s.connect);
  const disconnect = useBattleStore((s) => s.disconnect);
  const cancelQueue = useBattleStore((s) => s.cancelQueue);
  const forfeitAndReturn = useBattleStore((s) => s.forfeitAndReturn);
  const resetToPrep = useBattleStore((s) => s.resetToPrep);

  useEffect(() => {
    if (!account?.authenticated) return;
    void loadConfig();
    void loadLoadout();
    connect();
    return () => disconnect();
  }, [account?.authenticated, connect, disconnect, loadConfig, loadLoadout]);

  useEffect(() => {
    if (!result) return;
    void reloadData();
  }, [result, reloadData]);

  useEffect(() => {
    if (phase !== 'matched' && phase !== 'playing' && phase !== 'roundEnd') return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [phase]);

  const counts = useMemo(() => ownedCountMap(cards), [cards]);
  const serverNow = clock + serverOffset;
  const characters = config?.characters?.length ? config.characters : DEFAULT_CHARACTERS;

  const handleBack = () => {
    switch (resolveBattleBack(phase)) {
      case 'cancel-queue':
        void cancelQueue();
        return;
      case 'confirm-forfeit':
        // 不直接认输：先弹二次确认，取消则留在对局。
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
        <div className="battle-login">
          <IconShield size={42} />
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
        <div className="battle-login">
          <IconShield size={42} />
          <h1>对战服务没准备好</h1>
          <p>{configError}</p>
          <button type="button" className="battle-primary-btn" onClick={() => void loadConfig()}>重新加载</button>
          <button type="button" className="battle-text-btn" onClick={() => navigate('/play/map')}>回地图</button>
        </div>
      </div>
    );
  }

  return (
    <div className={`battle-page orientation-${orientation}`}>
      <div className="battle-stage">
        <BattleTopbar phase={phase} connected={connected} onBack={handleBack} onOpenLeaderboard={() => setLeaderboardOpen(true)} />
        {phase === 'prep' && (
          <PrepScreen config={config} characters={characters} counts={counts} onJoin={() => void useBattleStore.getState().joinQueue()} />
        )}
        {phase === 'queue' && <QueueScreen config={config} serverNow={serverNow} onCancel={() => void cancelQueue()} />}
        {(phase === 'augment' || phase === 'matched' || phase === 'playing' || phase === 'roundEnd') && room && (
          <BattleScreen room={room} config={config} serverNow={serverNow} />
        )}
        {phase === 'result' && result && (
          <ResultScreen
            result={result}
            onAgain={resetToPrep}
            onHome={() => {
              resetToPrep();
              navigate('/play/map');
            }}
          />
        )}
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
      <BattleLeaderboardDrawer open={leaderboardOpen} onClose={() => setLeaderboardOpen(false)} />
    </div>
  );
}

function BattleTopbar({ phase, connected, onBack, onOpenLeaderboard }: { phase: string; connected: boolean; onBack: () => void; onOpenLeaderboard: () => void }) {
  const title = phase === 'prep' ? '赛前准备' : phase === 'queue' ? '寻找对手' : phase === 'augment' ? '锦囊妙计' : phase === 'result' ? '对局结算' : '答题对战';
  return (
    <header className="battle-topbar">
      <button type="button" className="battle-icon-btn" aria-label="返回" onClick={onBack}>
        <IconArrowLeft size={18} />
      </button>
      <div className="battle-title"><span className="battle-spark">✦</span>{title}<span className="battle-spark">✦</span></div>
      <div className="battle-topbar-right">
        {phase === 'prep' && (
          <button type="button" className="battle-lb-btn" onClick={onOpenLeaderboard}>排行榜</button>
        )}
        <span className={`battle-live ${connected ? 'online' : ''}`} aria-label={connected ? '已连接' : '连接中'}><span /></span>
      </div>
    </header>
  );
}

function PrepScreen({
  config,
  characters,
  counts,
  onJoin,
}: {
  config: BattleConfig | null;
  characters: BattleCharacter[];
  counts: Map<string, number>;
  onJoin: () => void;
}) {
  const characterId = useBattleStore((s) => s.characterId);
  const stakeRarity = useBattleStore((s) => s.stakeRarity);
  const stake = useBattleStore((s) => s.stake);
  const setCharacter = useBattleStore((s) => s.setCharacter);
  const setStakeRarity = useBattleStore((s) => s.setStakeRarity);
  const toggleStakeCard = useBattleStore((s) => s.toggleStakeCard);
  const clearStake = useBattleStore((s) => s.clearStake);
  const loadoutCardIds = useBattleStore((s) => s.loadoutCardIds);
  const toggleLoadoutCard = useBattleStore((s) => s.toggleLoadoutCard);
  const clearLoadout = useBattleStore((s) => s.clearLoadout);

  const required = stakeRequired(config, stakeRarity);
  const total = Object.values(stake).reduce((sum, value) => sum + value, 0);
  const units = stakeUnits(config, stakeRarity);
  const list = CARDS.filter((card) => card.rarity === stakeRarity && (counts.get(card.id) ?? 0) > 0);

  return (
    <main className="battle-prep">
      <div className="battle-prep-head">
        <h1>准备好了吗？</h1>
      </div>

      <section className="battle-prep-section">
        <div className="battle-section-title">
          <span className="battle-step">1</span>
          <h2>选择你的伙伴</h2>
          <span className="battle-section-en">CHOOSE CHARACTER</span>
        </div>
        <div className="battle-char-grid" data-story-anchor="battle.char">
          {characters.map((character) => {
            const selected = character.id === characterId;
            return (
              <button
                key={character.id}
                type="button"
                className={`battle-char-card ${selected ? 'selected' : ''}`}
                aria-pressed={selected}
                onClick={() => setCharacter(character.id)}
              >
                <img src={characterArt(character.id)} alt={character.name} draggable={false} />
                <span className="battle-char-meta"><b>{character.name}</b><small>{character.categoryLabel}</small></span>
                {selected && <span className="battle-check">✓</span>}
              </button>
            );
          })}
        </div>
        <p className="battle-char-info">伙伴决定题库偏向：{characters.find((c) => c.id === characterId)?.categoryLabel ?? '历史'}类题目权重提高</p>
      </section>

      <BattleLoadoutBuilder
        ownedCounts={counts}
        loadoutCardIds={loadoutCardIds}
        onToggleCard={toggleLoadoutCard}
        onClear={clearLoadout}
      />

      <section className="battle-prep-section">
        <div className="battle-section-title">
          <span className="battle-step">3</span>
          <h2>选择对战赌注</h2>
          <span className="battle-section-en">SELECT STAKE</span>
        </div>
        <div className="battle-stake-summary">
          <div><small>投入价值</small><strong>{units} <em>注</em></strong></div>
          <span className="battle-summary-div" />
          <div><small>已选卡牌</small><strong>{total} <em>/ {required} 张</em></strong></div>
          <button type="button" className="battle-clear-btn" onClick={clearStake}>清空</button>
        </div>
        <div className="battle-stake-tabs" role="group" aria-label="赌注稀有度" data-story-anchor="battle.stake">
          {STAKE_TABS.map((rarity) => (
            <button key={rarity} type="button" className={stakeRarity === rarity ? 'active' : ''} aria-pressed={stakeRarity === rarity} onClick={() => setStakeRarity(rarity)}>
              {rarity}
            </button>
          ))}
        </div>
        <div className="battle-stake-grid">
          {list.map((card) => {
            const owned = counts.get(card.id) ?? 0;
            const selectedCopies = stake[card.id] ?? 0;
            return (
              <button
                key={card.id}
                type="button"
                className={`battle-stake-card ${selectedCopies > 0 ? 'selected' : ''}`}
                onClick={() => toggleStakeCard(card.id, owned, required)}
                title={`${card.name} · 持有 ${owned} 张`}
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
                <span className="battle-stake-rarity"><RarityBadge rarity={card.rarity} /></span>
                <span className="battle-stake-owned">持有 {owned}</span>
                {selectedCopies > 0 && <span className="battle-stake-picked">选 ×{selectedCopies}</span>}
              </button>
            );
          })}
          {list.length === 0 && <p className="battle-empty">这个稀有度还没有可用的卡牌</p>}
        </div>
        <p className="battle-stake-warn">对局失败，投入的赌注卡牌永久销毁。</p>
      </section>

      <div className="battle-prep-cta">
        <button type="button" className="battle-primary-btn" disabled={!characterId || total !== required} onClick={onJoin}>确认并开始匹配</button>
        <p>{total === required ? `已投入 ${units} 注 · 胜者获得 ${units === 2 ? '2' : '1'} 张奖励卡` : '请先把赌注凑齐'}</p>
      </div>
    </main>
  );
}

function QueueScreen({ config, serverNow, onCancel }: { config: BattleConfig | null; serverNow: number; onCancel: () => void }) {
  const queue = useBattleStore((s) => s.queue);
  const characterId = useBattleStore((s) => s.characterId);
  const stake = useBattleStore((s) => s.stake);
  const since = queue?.since ?? serverNow;
  const wait = Math.max(0, Math.floor((serverNow - since) / 1000));
  const character = config?.characters.find((item) => item.id === characterId) ?? DEFAULT_CHARACTERS.find((item) => item.id === characterId);
  const total = Object.values(stake).reduce((sum, value) => sum + value, 0);

  return (
    <main className="battle-queue">
      <div className="battle-queue-avatar">
        <img src={characterArt(characterId)} alt={character?.name ?? '伙伴'} draggable={false} />
        <span className="battle-queue-ring" />
      </div>
      <h1>正在寻找对手</h1>
      <div className="battle-queue-wait">{wait} 秒</div>
      <div className="battle-queue-summary"><span>{character?.name ?? '你的伙伴'} · {character?.categoryLabel ?? '综合'}</span><span>赌注 {total} 张</span></div>
      <p className="text-[11px] text-[var(--ink-500)] mt-1">若 30 秒内暂无玩家匹配，将自动安排 AI 陪练对战</p>
      <button type="button" className="battle-text-btn" onClick={onCancel}>取消匹配</button>
    </main>
  );
}

function BattleScreen({ room, config, serverNow }: { room: BattleRoomSnapshot; config: BattleConfig | null; serverNow: number }) {
  const selectedOption = useBattleStore((s) => s.selectedOption);
  const answer = useBattleStore((s) => s.answer);
  const forfeit = useBattleStore((s) => s.forfeit);
  const me = room.players[room.you];
  const opponent = room.players[room.you === 0 ? 1 : 0];
  const current = room.current;
  const isMyTurn = current?.turnPlayerId === me.playerId;
  const revealed = current?.correct !== undefined;
  const remaining = current && !revealed && room.deadline ? Math.max(0, (room.deadline - serverNow) / 1000) : 0;
  const totalQuestions = config?.questionsPerPlayer ?? 10;
  const lastRound = room.roundScores?.[room.roundScores.length - 1];
  const roundWinner = lastRound && lastRound.scores[0] !== lastRound.scores[1]
    ? room.players[lastRound.scores[0] > lastRound.scores[1] ? 0 : 1]
    : null;
  const nextIn = room.nextAt ? Math.max(0, room.nextAt - serverNow) : 0;

  return (
    <main className="battle-main">
      <div className="battle-round-line"><span>第 {room.round} / {room.maxRounds} 轮</span><span>{current ? `第 ${current.index + 1} / ${totalQuestions * 2} 题` : '准备中'}</span></div>

      <section className="battle-versus" aria-label="对战比分">
        <PlayerBadge player={me} active={!!isMyTurn} side="me" />
        <div className="battle-score"><div><span>{me.score}</span><i>:</i><span>{opponent.score}</span></div><small>正确题数</small></div>
        <PlayerBadge player={opponent} active={!isMyTurn && room.phase !== 'roundEnd'} side="op" />
      </section>

      <div className="battle-progress">
        <ProgressBar label={me.name} answered={me.answered} total={totalQuestions} />
        <ProgressBar label={opponent.name} answered={opponent.answered} total={totalQuestions} />
      </div>

      {room.phase === 'augment' && room.augment && (
        <AugmentPickerModal
          augment={room.augment}
          remainingSec={room.deadline ? Math.max(0, (room.deadline - serverNow) / 1000) : 10}
          onSelect={(id) => void useBattleStore.getState().selectAugment(id)}
          onReroll={() => void useBattleStore.getState().rerollAugment()}
        />
      )}

      {room.phase === 'roundStart' && (
        <section className="battle-round-card">
          <span className="battle-round-kicker">对局开始</span>
          <h2>{me.name} <em>VS</em> {opponent.name}</h2>
          <p>{room.firstPlayerId === me.playerId ? '本局你先手' : '对手先手'}</p>
          <strong>{Math.max(0, Math.ceil(nextIn / 1000))}</strong>
        </section>
      )}

      {(room.phase === 'question' || room.phase === 'reveal') && current && (
        <>
          {(me.activeSynergies?.length || me.augments?.length) ? (
            <div className="battle-hud-pills">
              {me.activeSynergies?.map((s) => (
                <span key={s.id} className="battle-hud-pill synergy" title={s.desc}>{s.name}·{s.level}</span>
              ))}
              {me.augments?.map((a) => (
                <span key={a.id} className={`battle-hud-pill augment ${a.tier}`} title={a.desc}>{a.name}</span>
              ))}
            </div>
          ) : null}
          {current.event && (
            <div className={`battle-event-banner ${current.event.polarity} ${current.event.negatedBySynergy ? 'negated' : ''}`}>
              <strong>{current.event.name}</strong>
              <span>{current.event.negatedBySynergy ? '已被「禅韵古刹/逢凶化吉」免疫！' : current.event.desc}</span>
            </div>
          )}
          <section className="battle-question-card">
            <div className="battle-question-meta"><span className="battle-category">{current.categoryLabel}</span><span>第 {current.index + 1} 题</span></div>
            <h2>{current.stem}</h2>
            <div className="battle-options">
              {current.options.map((option, index) => {
                const eliminated = current.eliminated?.includes(index) || current.event?.eliminatedOptions?.includes(index);
                const vanished = !revealed && current.event?.type === 'option_vanish' && !current.event.negatedBySynergy && current.event.hiddenOption === index;
                const blurred = !revealed && current.event?.type === 'blur_options' && !current.event.negatedBySynergy && remaining > (current.durationSec ?? 15) - 3.5;
                const classes = ['battle-opt'];
                if (selectedOption === index) classes.push('selected');
                if (eliminated) classes.push('eliminated');
                if (vanished) classes.push('vanished');
                if (blurred) classes.push('blurred');
                if (revealed && current.correctIndex === index) classes.push('correct');
                if (revealed && current.selected === index && current.correct === false && current.correctIndex !== index) classes.push('wrong');
                return (
                  <button key={`${current.id}-${index}`} type="button" className={classes.join(' ')} disabled={!isMyTurn || revealed || selectedOption !== null || !!eliminated} onClick={() => void answer(index)}>
                    <span className="battle-opt-letter">{String.fromCharCode(65 + index)}</span>
                    <span className="battle-opt-text">{vanished ? '???（迷雾遮蔽，可盲选）' : option}</span>
                  </button>
                );
              })}
            </div>
            {isMyTurn && !revealed && ((me.breakCharges ?? 0) > 0 || (me.swapCharges ?? 0) > 0) && (
              <div className="battle-skill-bar">
                {(me.breakCharges ?? 0) > 0 && (
                  <button type="button" className="battle-skill-btn" onClick={() => void useBattleStore.getState().useSkill('break')}>
                    破局排错 ×{me.breakCharges}
                  </button>
                )}
                {(me.swapCharges ?? 0) > 0 && (
                  <button type="button" className="battle-skill-btn" onClick={() => void useBattleStore.getState().useSkill('swap')}>
                    移花换题 ×{me.swapCharges}
                  </button>
                )}
              </div>
            )}
          </section>
          <div className={`battle-turn-banner ${isMyTurn ? 'mine' : ''}`}>
            {revealed
              ? (current.scoreBreakdown?.length ? current.scoreBreakdown.join(' · ') : current.correct ? '回答正确 · +10' : current.selected === undefined ? '时间到 · 未作答' : '回答错误')
              : isMyTurn ? '当前轮到你答题 · 请尽快作答' : '等待对手作答…'}
          </div>
          <TimerRing remaining={remaining} total={current.durationSec ?? config?.questionSeconds ?? 15} />
        </>
      )}

      {room.phase === 'roundEnd' && (
        <section className="battle-round-card">
          <span className="battle-round-kicker">第 {room.round} 轮结束</span>
          <h2>{lastRound?.scores[0] ?? 0} <em>:</em> {lastRound?.scores[1] ?? 0}</h2>
          <p>{roundWinner ? `${roundWinner.name} 拿下本轮` : room.round >= room.maxRounds ? '全部轮次平局 · 赌注原样退回' : '平局 · 加赛即将开始'}</p>
          <strong>{Math.max(0, Math.ceil(nextIn / 1000))}</strong>
        </section>
      )}

      {room.phase === 'matchEnd' && <section className="battle-round-card"><span className="battle-round-kicker">结算中</span><h2>正在核对本局结果</h2></section>}

      <button type="button" className="battle-forfeit" onClick={() => void forfeit()}>认输并结束本局</button>
    </main>
  );
}

function PlayerBadge({ player, active, side }: { player: BattleRoomSnapshot['players'][number]; active: boolean; side: 'me' | 'op' }) {
  return (
    <div className={`battle-player ${active ? 'active' : ''} ${side}`}>
      <div className="battle-avatar"><img src={characterArt(player.characterId)} alt={player.name} draggable={false} /></div>
      <div className="battle-player-name">{side === 'me' ? '我方' : '对手'} · {player.name}</div>
      <div className="battle-player-role">{player.characterName} · {player.categoryLabel}</div>
    </div>
  );
}

function ProgressBar({ label, answered, total }: { label: string; answered: number; total: number }) {
  return (
    <div className="battle-progress-row">
      <span>{label}</span>
      <div><i style={{ width: `${Math.min(100, (answered / total) * 100)}%` }} /></div>
      <em>{answered}/{total}</em>
    </div>
  );
}

function TimerRing({ remaining, total }: { remaining: number; total: number }) {
  const size = 92;
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = Math.max(0, Math.min(1, remaining / total));
  const low = remaining <= 3;
  return (
    <div className={`battle-timer ${low ? 'low' : ''}`} aria-label={`剩余 ${remaining.toFixed(1)} 秒`}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle className="battle-ring-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
        <circle className="battle-ring-progress" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} style={{ strokeDasharray: circumference, strokeDashoffset: circumference * (1 - fraction) }} />
      </svg>
      <span>{remaining.toFixed(1)}<small>s</small></span>
    </div>
  );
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

function ResultScreen({ result, onAgain, onHome }: { result: BattleResultView; onAgain: () => void; onHome: () => void }) {
  const navigate = useNavigate();
  const copy = resultCopy(result.outcome);
  const win = result.outcome === 'win';
  const lose = result.outcome === 'lose';
  return (
    <main className="battle-result">
      <div className={`battle-result-mark ${copy.cls}`}>{copy.mark}</div>
      <p className="battle-result-score">{result.scores[0]} <em>:</em> {result.scores[1]}</p>
      <p className="battle-result-sub">{copy.sub}</p>
      {win && result.rewardBoosted && (
        <div className="mx-auto mb-2 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700">
          连续三日圣杯彩蛋生效 · SR+ 综合概率 +10%
        </div>
      )}

      {win && (
        <div className="battle-reward-grid">
          {result.rewards.map((reward, index) => (
            <article key={`${reward.cardDefId}-${index}`} className="battle-reward-card">
              <img src={reward.artUrl} alt={reward.name} draggable={false} />
              <div><RarityBadge rarity={reward.rarity as Rarity} /><b>{reward.name}</b><small>{reward.isNew ? '新卡入册' : '重复卡 · 已累计'}</small></div>
            </article>
          ))}
        </div>
      )}

      {lose && result.lostStake.length > 0 && (
        <div className="battle-lost-row">
          {result.lostStake.map((stake, index) => {
            const def: CardDef | undefined = getCard(stake.cardDefId);
            return <span key={`${stake.cardDefId}-${index}`} className="battle-lost-chip">{def ? <img src={cardThumbUrl(def)} alt={def.name} loading="lazy" decoding="async" draggable={false} /> : null}{def?.name ?? stake.cardDefId} ×{stake.copies}</span>;
          })}
        </div>
      )}

      <div className="battle-result-rounds">{result.rounds.map((round) => <span key={round.round}>第 {round.round} 轮 {round.scores[0]} : {round.scores[1]}</span>)}</div>
      <div className="battle-result-actions">
        <button type="button" className="battle-primary-btn" onClick={onAgain}>再来一局</button>
        <button type="button" className="battle-text-btn" onClick={onHome}>返回主页</button>
        <button type="button" className="battle-text-btn" onClick={() => navigate('/play/collection')}>回图鉴</button>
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

  const reduced =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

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
          <div className="absolute inset-0 bg-black/50" onClick={onCancel} aria-hidden />
          <motion.div
            className="relative w-full max-w-[360px] rounded-[var(--radius-24)] bg-[var(--surface-0)] p-6 shadow-[var(--shadow-panel)]"
            initial={{ opacity: 0, scale: reduced ? 1 : 0.92, y: reduced ? 0 : 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.96, y: reduced ? 0 : 8 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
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
