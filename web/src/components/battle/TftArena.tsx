import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useTftStore } from '@/store/useTftStore';
import { useGameStore } from '@/store/useGameStore';
import type { TftLobbyView, TftSeat, TftUnit } from '@/api/battle';
import { SPRING_UI, battleHaptic, usePrefersReducedMotion } from './battleMotion';
import { emitBattleVfx } from './BattleVfxCanvas';
import { emitBanner, emitScreenImpact, VictoryConfetti } from './BattleFxLayer';
import { battleSfx } from './battleSfx';
import {
  CardInspectModal,
  InterestCoins,
  SkillGlyph,
  SynergyEmblem,
  TacticalCardTile,
  VisualSeatStrip,
} from './BattleVisuals';

const PHASE_LABEL: Record<TftLobbyView['phase'], string> = {
  augment: '海克斯',
  prep: '备战',
  combat: '对决',
  finished: '结算',
};

const SKILL_META = [
  { id: 'break', name: '破局', cost: 2, desc: '排除 1 个错项' },
  { id: 'swap', name: '移花', cost: 2, desc: '更换当前题' },
  { id: 'wager', name: '孤注', cost: 3, desc: '答对双倍分' },
  { id: 'sabotage', name: '迷雾', cost: 3, desc: '干扰对手视野' },
] as const;

export function TftArena({ onExit }: { onExit: () => void }) {
  const dust = useGameStore((s) => s.getDust());
  const reduced = usePrefersReducedMotion();
  const {
    connected,
    queue,
    lobby,
    serverOffset,
    error,
    connect,
    disconnect,
    joinQueue,
    cancelQueue,
    act,
    surrender,
    leaveFinished,
  } = useTftStore();

  const [now, setNow] = useState(() => Date.now());
  const [selectedMode, setSelectedMode] = useState<'free' | 'bounty'>('free');
  const [showSynergyDetail, setShowSynergyDetail] = useState(false);
  const [showSurrenderConfirm, setShowSurrenderConfirm] = useState(false);
  const [inspectCardId, setInspectCardId] = useState<string | null>(null);

  const prevLobbyRef = useRef<TftLobbyView | null>(null);

  useEffect(() => {
    connect();
    return () => {
      const cur = useTftStore.getState().lobby;
      if (cur?.finished || cur?.me?.eliminated) {
        useTftStore.getState().leaveFinished();
      }
      disconnect();
    };
  }, [connect, disconnect]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  // Snapshot Diff 驱动高张力粒子/震动/横幅/音效
  useEffect(() => {
    const prev = prevLobbyRef.current;
    prevLobbyRef.current = lobby;
    if (!lobby || !lobby.me) return;

    const me = lobby.me;
    const prevMe = prev?.matchId === lobby.matchId ? prev.me : undefined;

    if (!prev || prev.matchId !== lobby.matchId) {
      if (lobby.portal && !lobby.finished && !me.eliminated) {
        emitBanner({
          title: `传送门 · ${lobby.portal.name}`,
          sub: lobby.portal.desc,
          tone: 'jade',
        });
      }
      return;
    }

    if (prevMe) {
      const prevMaxStarByDef = new Map<string, number>();
      [...prevMe.board, ...prevMe.bench].forEach((u) => {
        prevMaxStarByDef.set(u.cardDefId, Math.max(prevMaxStarByDef.get(u.cardDefId) ?? 1, u.star));
      });
      let upgradedStar: 2 | 3 | null = null;
      let upgradedName = '';
      [...me.board, ...me.bench].forEach((u) => {
        const oldMax = prevMaxStarByDef.get(u.cardDefId) ?? 1;
        if (u.star > oldMax && (u.star === 2 || u.star === 3)) {
          if (!upgradedStar || u.star > upgradedStar) {
            upgradedStar = u.star;
            upgradedName = u.name;
          }
        }
      });
      if (upgradedStar === 3) {
        emitBattleVfx({ type: 'starMerge', star: 3 });
        emitScreenImpact('flash-prismatic');
        emitScreenImpact('shake-lg');
        emitBanner({ title: `★★★ 三星觉醒 · ${upgradedName}`, sub: '战力暴涨 · 棱彩星爆', tone: 'prismatic' });
        battleSfx.starMerge(3);
        battleHaptic.victory();
      } else if (upgradedStar === 2) {
        emitBattleVfx({ type: 'starMerge', star: 2 });
        emitScreenImpact('flash-gold');
        emitScreenImpact('shake-sm');
        emitBanner({ title: `★★ 二星合成 · ${upgradedName}`, tone: 'gold' });
        battleSfx.starMerge(2);
        battleHaptic.accent();
      }

      const prevSyns = new Set(prevMe.activeSynergies.map((s) => `${s.id}:${s.tier}`));
      const newHighlight = me.activeSynergies.find(
        (s) => !prevSyns.has(`${s.id}:${s.tier}`) && (s.isCombo || s.tier === 'prismatic'),
      );
      if (newHighlight) {
        emitBattleVfx({ type: 'prismaticFlash' });
        emitScreenImpact('flash-prismatic');
        emitBanner({
          title: newHighlight.isCombo ? `跨轴组合 · ${newHighlight.name}` : `棱彩羁绊 · ${newHighlight.name}`,
          sub: newHighlight.desc,
          tone: 'prismatic',
        });
        battleSfx.prismatic();
      }

      if (!prevMe.eliminated && me.eliminated) {
        emitBattleVfx({ type: 'damageSlash', heavy: true, eliminated: true });
        emitScreenImpact('flash-red');
        emitScreenImpact('shake-lg');
        emitBanner({
          title: `第 ${me.rank} 名 · 淘汰出局`,
          sub: me.rewardDust > 0 ? `结算 +${me.rewardDust} 尘` : '重整旗鼓再战',
          tone: 'crimson',
        });
        battleSfx.eliminated();
        battleHaptic.wrong();
      } else if (me.hp < prevMe.hp) {
        const drop = prevMe.hp - me.hp;
        const heavy = drop >= 14;
        emitBattleVfx({ type: 'damageSlash', heavy });
        emitScreenImpact('flash-red');
        emitScreenImpact(heavy ? 'shake-lg' : 'shake-sm');
        battleSfx.damage(heavy);
        battleHaptic.wrong();
      }
    }

    if (!prev.finished && lobby.finished && me.rank === 1) {
      emitBattleVfx({ type: 'victoryFireworks', crown: true });
      emitScreenImpact('flash-gold');
      emitBanner({
        title: '第一名 · 闽都之巅',
        sub: `斩获 +${me.rewardDust} 尘 · +${me.rewardScore} 分`,
        tone: 'gold',
      });
      battleSfx.victory();
      battleHaptic.victory();
    }

    const room = lobby.combat?.room;
    const prevRoom = prev.combat?.room;
    if (room && prevRoom) {
      const meP = room.players[room.you];
      const prevMeP = prevRoom.players[prevRoom.you];
      const curStreak = meP?.streak ?? 0;
      const oldStreak = prevMeP?.streak ?? 0;
      const curAns = room.totalAnswered?.[room.you] ?? 0;
      const oldAns = prevRoom.totalAnswered?.[prevRoom.you] ?? 0;
      if (curStreak > oldStreak) {
        battleSfx.correct(curStreak);
        if (curStreak >= 2) {
          emitBattleVfx({ type: 'comboBurst', level: curStreak, prismatic: curStreak >= 4 });
        }
      } else if (curAns > oldAns && curStreak === 0) {
        battleSfx.wrong();
      }
    }
  }, [lobby]);

  const remainSec = lobby?.deadline ? Math.max(0, Math.ceil((lobby.deadline - (now + serverOffset)) / 1000)) : 0;
  const maxStageSec = lobby?.phase === 'prep' ? 25 : lobby?.phase === 'augment' ? 14 : 18;
  const timerPct = Math.max(0, Math.min(100, (remainSec / maxStageSec) * 100));

  const ownedCardCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!lobby?.me) return map;
    [...(lobby.me.board ?? []), ...(lobby.me.bench ?? [])].forEach((u) => {
      map.set(u.cardDefId, (map.get(u.cardDefId) ?? 0) + (u.star === 1 ? 1 : u.star === 2 ? 3 : 9));
    });
    return map;
  }, [lobby]);

  // 1. 浅色磨砂 Bento 竞技大厅
  if (!lobby && !queue) {
    return (
      <div className="tft-lobby-wrap">
        <motion.div
          className="battle-glass-card tft-hero-card"
          initial={reduced ? false : { opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={SPRING_UI}
        >
          <div className="tft-hero-badge">8人捉对淘汰 · 真实卡面升星 · 双轴羁绊</div>
          <h2>闽都之战</h2>

          <div className="tft-hero-cards-fan" aria-hidden>
            <img src="/assets/cards/card-ur-02-chuanzheng.webp" alt="" />
            <img src="/assets/cards/card-ssr-02-tuotaiqiqi.webp" alt="" />
            <img src="/assets/cards/card-sr-01-shuixiexintai.webp" alt="" />
          </div>

          <div className="tft-mode-cards">
            <button
              type="button"
              className={`tft-mode-card ${selectedMode === 'free' ? 'active' : ''}`}
              onClick={() => {
                battleHaptic.tap();
                setSelectedMode('free');
              }}
            >
              <span className="tft-mode-icon">🎋</span>
              <strong>免费娱乐场</strong>
              <span className="tft-mode-entry">0 尘 · 冠军 60 尘</span>
            </button>
            <button
              type="button"
              className={`tft-mode-card bounty ${selectedMode === 'bounty' ? 'active' : ''}`}
              onClick={() => {
                battleHaptic.tap();
                setSelectedMode('bounty');
              }}
            >
              <span className="tft-mode-icon">🏆</span>
              <strong>50 尘赏金场</strong>
              <span className="tft-mode-entry">现有 {dust} 尘 · 冠军 180 尘</span>
            </button>
          </div>

          <div className="tft-lobby-actions">
            <button
              type="button"
              className="battle-primary-btn tft-cta-main"
              disabled={selectedMode === 'bounty' && dust < 50}
              onClick={() => {
                battleHaptic.accent();
                void joinQueue(selectedMode, false);
              }}
            >
              {selectedMode === 'bounty' && dust < 50 ? '尘埃不足 50' : '8人匹配'}
            </button>
            <button
              type="button"
              className="tft-secondary-btn"
              disabled={selectedMode === 'bounty' && dust < 50}
              onClick={() => {
                battleHaptic.accent();
                void joinQueue(selectedMode, true);
              }}
            >
              单人极速开局
            </button>
            <button type="button" className="tft-ghost-btn" onClick={onExit}>
              切回 1v1
            </button>
          </div>
          {error && <div className="tft-error">{error}</div>}
        </motion.div>
      </div>
    );
  }

  // 2. 匹配排队中
  if (!lobby && queue) {
    const queueLeft = Math.max(0, Math.ceil((queue.since + 25000 - (now + serverOffset)) / 1000));
    return (
      <div className="tft-lobby-wrap">
        <motion.div
          className="battle-glass-card tft-hero-card"
          initial={reduced ? false : { opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING_UI}
        >
          <div className="tft-hero-badge">{queue.mode === 'bounty' ? '50 尘赏金场' : '免费娱乐场'}</div>
          <h2>集结弈士 {queue.count} / 8</h2>
          <div className="tft-queue-pips" aria-hidden>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <span key={i} className={i < queue.count ? 'lit' : ''} />
            ))}
          </div>
          <p className="tft-queue-stat">{queueLeft}s 后自动补齐 AI 弈士</p>
          <div className="tft-lobby-actions">
            <button type="button" className="battle-primary-btn" onClick={() => void joinQueue(queue.mode, true)}>
              立即开局
            </button>
            <button type="button" className="tft-ghost-btn" onClick={() => void cancelQueue()}>
              取消排队
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  if (!lobby || !lobby.me) return null;
  const me = lobby.me;
  const aliveCount = lobby.seats.filter((s) => !s.eliminated).length;
  const sortedSeats = [...lobby.seats].sort((a, b) => {
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    if (!a.eliminated) return b.hp - a.hp;
    return a.rank - b.rank;
  });

  // 3. 个人已淘汰或终局结算舞台
  if (lobby.finished || me.eliminated) {
    const isChamp = me.rank === 1;
    return (
      <div className="tft-finish-wrap">
        <motion.div
          className={`battle-glass-card tft-finish-card ${isChamp ? 'champion' : ''}`}
          initial={reduced ? false : { opacity: 0, scale: 0.92, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={SPRING_UI}
        >
          {isChamp && <VictoryConfetti />}
          <div className="tft-finish-rank">第 {me.rank || aliveCount} 名</div>
          <h2>{isChamp ? '登顶闽都之巅！' : lobby.finished ? '对局结束' : '本局已淘汰'}</h2>
          <div className="tft-finish-rewards">
            <span>+{me.rewardDust} 尘埃</span>
            <span>+{me.rewardScore} 月榜分</span>
          </div>
          <div className="tft-standings-list">
            {sortedSeats.map((s) => (
              <div key={s.index} className={`tft-standing-row ${s.index === me.index ? 'me' : ''} ${s.eliminated ? 'dead' : ''}`}>
                <span className="rank">#{s.rank || '-'}</span>
                <span className="name">
                  {s.name}
                  {s.isBot ? ' · AI' : ''}
                </span>
                <span className="hp">{s.eliminated ? '淘汰' : `${s.hp} HP`}</span>
              </div>
            ))}
          </div>
          <div className="tft-lobby-actions">
            <button type="button" className="battle-primary-btn" onClick={() => leaveFinished()}>
              再来一局
            </button>
            <button
              type="button"
              className="tft-ghost-btn"
              onClick={() => {
                leaveFinished();
                onExit();
              }}
            >
              返回准备页
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  const xpPct = me.xpNext > 0 ? Math.min(100, Math.round((me.xp / me.xpNext) * 100)) : 100;
  const emptyBoardSlots = Math.max(0, me.level - me.board.length);

  return (
    <div className="tft-arena">
      {/* 紧凑浅色磨砂 HUD 顶栏 */}
      <header className="tft-hud">
        <div className="tft-hud-left">
          <span className="tft-stage-pill">
            S{lobby.stage} · {PHASE_LABEL[lobby.phase]}
          </span>
          <div className="tft-timer-bar" title={`剩余 ${remainSec} 秒`}>
            <i style={{ width: `${timerPct}%` }} />
            <span>{remainSec}s</span>
          </div>
          {lobby.portal && <span className="tft-portal-pill">{lobby.portal.name}</span>}
        </div>

        <div className="tft-hud-right">
          <span className={`tft-hp-pill ${me.hp <= 25 ? 'danger' : ''}`}>♥ {me.hp}</span>
          <span className="tft-gold-pill">
            🪙 {me.gold}
            <InterestCoins gold={me.gold} />
          </span>
          <span className="tft-pop-pill">
            👥 {me.board.length}/{me.level}
          </span>
          <span className="tft-power-pill" title="当前上阵总战力（星级与高稀有度自动加成）">
            ⚔ {me.boardPower ?? 0}
          </span>
          {me.streak !== 0 && (
            <span className={`tft-streak-pill ${me.streak > 0 ? 'win' : 'lose'}`}>
              {me.streak > 0 ? `🔥 ${me.streak}` : `❄ ${Math.abs(me.streak)}`}
            </span>
          )}
          <button
            type="button"
            className="tft-surrender-btn"
            onClick={() => {
              battleHaptic.tap();
              setShowSurrenderConfirm(true);
            }}
          >
            弃权
          </button>
        </div>
      </header>

      {/* 常驻 8 人头像环 + 分段血条战况带 */}
      <VisualSeatStrip seats={lobby.seats} myIndex={me.index} showReady={lobby.phase === 'prep'} />

      {!connected && <div className="tft-banner-warn">实时连接重连中…</div>}
      {error && <div className="tft-error">{error}</div>}

      {/* 精绘 SVG 双轴羁绊纹章带 */}
      {me.activeSynergies.length > 0 && (
        <section className="tft-synergy-strip">
          <div className="tft-synergy-pills">
            {me.activeSynergies.map((syn) => (
              <SynergyEmblem
                key={syn.id}
                id={syn.id}
                name={syn.name}
                count={syn.count}
                tier={syn.tier}
                isCombo={syn.isCombo}
                desc={syn.desc}
                active={showSynergyDetail}
                onClick={() => setShowSynergyDetail((v) => !v)}
              />
            ))}
          </div>
          {showSynergyDetail && (
            <div className="tft-synergy-detail-grid">
              {me.activeSynergies.map((syn) => (
                <div key={syn.id} className="tft-syn-detail-item">
                  <strong>
                    {syn.name} ({syn.count})
                  </strong>
                  <small>{syn.desc}</small>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 主舞台：海克斯三选一 */}
      {lobby.phase === 'augment' && lobby.augment && (
        <section className="battle-glass-card tft-stage-card tft-augment-box">
          <div className="tft-stage-head">
            <span className={`tft-aug-tier tier-${lobby.augment.tier}`}>
              {lobby.augment.tier === 'prismatic' ? '棱彩海克斯' : lobby.augment.tier === 'gold' ? '金阶海克斯' : '银阶海克斯'}
            </span>
            <button
              type="button"
              className="tft-ghost-btn"
              disabled={lobby.augment.rerolled}
              onClick={() => {
                battleSfx.shopRoll();
                void act('rerollAugment');
              }}
            >
              {lobby.augment.rerolled ? '已刷新' : '免费刷新'}
            </button>
          </div>
          <div className="tft-aug-grid">
            {lobby.augment.choices.map((c, idx) => (
              <motion.button
                key={c.id}
                type="button"
                className={`tft-aug-card tier-${c.tier}`}
                initial={reduced ? false : { opacity: 0, y: 14, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ ...SPRING_UI, delay: idx * 0.06 }}
                whileHover={reduced ? undefined : { y: -4, scale: 1.02 }}
                whileTap={reduced ? undefined : { scale: 0.97 }}
                onClick={() => {
                  battleHaptic.accent();
                  if (c.tier === 'prismatic') {
                    emitBattleVfx({ type: 'prismaticFlash' });
                    emitScreenImpact('flash-prismatic');
                    battleSfx.prismatic();
                  } else {
                    emitScreenImpact('flash-gold');
                    battleSfx.buy();
                  }
                  void act('augment', { augmentId: c.id });
                }}
              >
                <strong>{c.name}</strong>
                <small>{c.desc}</small>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {/* 主舞台：备战棋盘（真实 3:4 抽卡卡面 + 实体底座）+ 浅色磨砂商店 Dock */}
      {lobby.phase === 'prep' && (
        <div className="tft-prep-stage">
          <section className="battle-glass-card tft-stage-card">
            <div className="tft-board-head">
              <span>上阵阵容 ({me.board.length}/{me.level})</span>
              <button
                type="button"
                className={`tft-ready-btn ${me.ready ? 'done' : ''}`}
                disabled={me.ready}
                onClick={() => {
                  battleHaptic.tap();
                  void act('ready');
                }}
              >
                {me.ready ? '已就绪 · 等待对决' : '准备开战'}
              </button>
            </div>

            <div className="tft-card-row">
              <AnimatePresence mode="popLayout">
                {me.board.map((u) => (
                  <TftUnitCard
                    key={u.instanceId}
                    unit={u}
                    reduced={reduced}
                    onToggle={() => void act('toggle', { instanceId: u.instanceId })}
                    onSell={() => void act('sell', { instanceId: u.instanceId })}
                    onInspect={() => setInspectCardId(u.cardDefId)}
                  />
                ))}
              </AnimatePresence>
              {Array.from({ length: emptyBoardSlots }).map((_, idx) => (
                <div key={`empty-${idx}`} className="tft-pedestal-empty" aria-hidden>
                  <span>+</span>
                </div>
              ))}
            </div>

            {me.bench.length > 0 && (
              <>
                <div className="tft-bench-label">备战席 ({me.bench.length}/8)</div>
                <div className="tft-card-row bench">
                  <AnimatePresence mode="popLayout">
                    {me.bench.map((u) => (
                      <TftUnitCard
                        key={u.instanceId}
                        unit={u}
                        reduced={reduced}
                        compact
                        onToggle={() => void act('toggle', { instanceId: u.instanceId })}
                        onSell={() => void act('sell', { instanceId: u.instanceId })}
                        onInspect={() => setInspectCardId(u.cardDefId)}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              </>
            )}
          </section>

          {/* 浅色磨砂商店 Dock：真实抽卡卡面 */}
          <section className="battle-glass-card tft-shop-dock">
            <div className="tft-dock-controls">
              <button
                type="button"
                className="tft-dock-btn roll"
                disabled={me.gold < 2}
                onClick={() => {
                  battleHaptic.tap();
                  battleSfx.shopRoll();
                  void act('reroll');
                }}
              >
                <span>↻ 刷新商店</span>
                <b>2 金</b>
              </button>
              <button
                type="button"
                className="tft-dock-btn xp"
                disabled={me.gold < 4 || me.level >= 7}
                onClick={() => {
                  battleHaptic.tap();
                  battleSfx.buy();
                  void act('level');
                }}
              >
                <span className="tft-xp-label">
                  <span>{me.level >= 7 ? 'Lv.7 满级' : `▲ 升级 Lv.${me.level}`}</span>
                  <i className="tft-xp-bar"><b style={{ width: `${xpPct}%` }} /></i>
                </span>
                <b>{me.level >= 7 ? 'MAX' : '4 金'}</b>
              </button>
            </div>

            <div className="tft-shop-grid">
              {me.shop.map((offer, idx) => {
                const owned = ownedCardCounts.get(offer.cardDefId) ?? 0;
                const mergeHint = !offer.bought ? (owned >= 2 ? 'merge' : owned === 1 ? 'pair' : undefined) : undefined;
                return (
                  <TacticalCardTile
                    key={`${offer.cardDefId}-${idx}`}
                    cardDefId={offer.cardDefId}
                    name={offer.name}
                    rarity={offer.rarity}
                    tags={offer.tags}
                    cost={offer.cost}
                    bought={offer.bought || me.gold < offer.cost}
                    mergeHint={mergeHint}
                    onPrimary={() => {
                      battleHaptic.tap();
                      battleSfx.buy();
                      void act('buy', { offerIndex: idx });
                    }}
                    onInspect={() => setInspectCardId(offer.cardDefId)}
                  />
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 主舞台：捉对战斗期（含双方上阵卡列阵 + 符文技能） */}
      {lobby.phase === 'combat' && lobby.combat && (
        <TftCombatView
          combat={lobby.combat}
          seats={lobby.seats}
          gold={me.gold}
          reduced={reduced}
          onAnswer={(qId, opt) => {
            battleHaptic.tap();
            void act('answer', { questionId: qId, option: opt });
          }}
          onSkill={(sk) => {
            battleHaptic.accent();
            emitBattleVfx({ type: 'skillCast', skill: sk });
            if (sk === 'wager') emitScreenImpact('flash-gold');
            if (sk === 'sabotage') emitScreenImpact('flash-violet');
            battleSfx.skill(sk);
            void act('skill', { skill: sk });
          }}
        />
      )}

      <CardInspectModal cardDefId={inspectCardId} onClose={() => setInspectCardId(null)} />

      {/* 主动弃权二次确认弹窗 */}
      <AnimatePresence>
        {showSurrenderConfirm && (
          <motion.div
            className="tft-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="tft-modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="tft-surrender-title"
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
              transition={SPRING_UI}
            >
              <h3 id="tft-surrender-title">确认放弃本局「闽都之战」？</h3>
              <p>
                当前场内剩余 <b>{aliveCount}</b> 位棋手。主动弃权将立即判为第 <b>{aliveCount}</b> 名并按当前名次结算奖励
                {lobby.mode === 'bounty' ? '（赏金场前 4 名方可瓜分奖池）' : ''}。
              </p>
              <div className="tft-modal-actions">
                <button
                  type="button"
                  className="tft-ghost-btn"
                  onClick={() => setShowSurrenderConfirm(false)}
                >
                  继续对局
                </button>
                <button
                  type="button"
                  className="tft-danger-btn"
                  onClick={() => {
                    battleHaptic.wrong();
                    battleSfx.surrender();
                    setShowSurrenderConfirm(false);
                    void surrender();
                  }}
                >
                  确认弃权
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function TftUnitCard({
  unit,
  reduced,
  compact,
  onToggle,
  onSell,
  onInspect,
}: {
  unit: TftUnit;
  reduced: boolean;
  compact?: boolean;
  onToggle: () => void;
  onSell: () => void;
  onInspect: () => void;
}) {
  return (
    <motion.div
      layout={!reduced}
      initial={reduced ? false : { opacity: 0, scale: 0.86 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.82 }}
      transition={SPRING_UI}
    >
      <TacticalCardTile
        cardDefId={unit.cardDefId}
        name={unit.name}
        rarity={unit.rarity}
        tags={unit.tags}
        star={unit.star}
        power={unit.power}
        compact={compact}
        onPrimary={onToggle}
        onSell={onSell}
        onInspect={onInspect}
      />
    </motion.div>
  );
}

function TftCombatView({
  combat,
  seats,
  gold,
  reduced,
  onAnswer,
  onSkill,
}: {
  combat: NonNullable<TftLobbyView['combat']>;
  seats: TftSeat[];
  gold: number;
  reduced: boolean;
  onAnswer: (questionId: string, option: number) => void;
  onSkill: (skill: 'break' | 'swap' | 'wager' | 'sabotage') => void;
}) {
  const room = combat.room;
  const mePlayer = room.players[room.you];
  const oppPlayer = room.players[room.you === 0 ? 1 : 0];
  const q = room.current;
  const revealed = q?.correct !== undefined;
  const isMyTurn = Boolean(q && !revealed && q.turnPlayerId === mePlayer.playerId);
  const ghostLabel = combat.ghostOf >= 0 ? ` · ${seats[combat.ghostOf]?.name ?? ''}镜像` : '';

  const turnNotifiedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!q || !isMyTurn) return;
    const key = `${q.id}:${q.index}:${q.turnPlayerId}`;
    if (turnNotifiedRef.current === key) return;
    turnNotifiedRef.current = key;
    emitBanner({ title: '轮到你作答！', sub: '请抓紧时间选择答案', tone: 'jade' });
    battleSfx.turnStart();
    battleHaptic.tap();
  }, [q, isMyTurn]);

  return (
    <motion.section
      className="battle-glass-card tft-stage-card tft-combat-stage"
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING_UI}
    >
      <div className="tft-vs-bar">
        <div className={`tft-vs-side you ${isMyTurn ? 'acting' : ''}`}>
          <strong>{mePlayer.name}</strong>
          {isMyTurn && <span className="battle-turn-tag">作答中</span>}
          <b>{mePlayer.score}</b>
        </div>
        <div className="tft-vs-mid">
          <span>VS</span>
          <small>{ghostLabel || `第 ${room.round} 题`}</small>
        </div>
        <div className={`tft-vs-side opp ${q && !revealed && !isMyTurn ? 'acting' : ''}`}>
          <b>{oppPlayer.score}</b>
          {q && !revealed && !isMyTurn && <span className="battle-turn-tag opp">作答中</span>}
          <strong>{oppPlayer.name}</strong>
        </div>
      </div>

      {q ? (
        <div className={`tft-question-box ${isMyTurn ? 'my-turn' : !revealed ? 'opp-turn' : ''} ${q.sabotaged ? 'sabotaged' : ''}`}>
          <div className={`tft-turn-pill ${isMyTurn ? 'mine' : revealed ? 'done' : 'opp'}`}>
            {revealed
              ? q.correct
                ? '✓ 回答正确'
                : '✕ 本题已揭晓'
              : isMyTurn
                ? '⚡ 你的回合 · 请作答'
                : `⏳ 对手回合 · ${oppPlayer.name} 思考中…`}
          </div>
          {q.sabotaged && <div className="tft-sabotage-banner">迷雾干扰中 — 视野受限</div>}
          <p className="tft-stem">{q.stem}</p>
          <div className="tft-opts">
            {q.options.map((opt, idx) => {
              const elim = q.eliminated?.includes(idx);
              const picked = q.selected === idx;
              const isCorrect = revealed && q.correctIndex === idx;
              return (
                <motion.button
                  key={idx}
                  type="button"
                  disabled={!isMyTurn || revealed || q.selected !== undefined || elim}
                  whileTap={!isMyTurn || revealed || elim || reduced ? undefined : { scale: 0.97 }}
                  className={`tft-opt-btn ${picked ? 'picked' : ''} ${elim ? 'elim' : ''} ${isCorrect ? 'correct' : ''}`}
                  onClick={() => onAnswer(q.id, idx)}
                >
                  <span className="opt-idx">{String.fromCharCode(65 + idx)}</span>
                  <span>{opt}</span>
                </motion.button>
              );
            })}
          </div>
          <div className="tft-skill-row">
            {SKILL_META.map((sk) => {
              const skillAllowed = sk.id === 'sabotage' ? !revealed : isMyTurn;
              return (
                <button
                  key={sk.id}
                  type="button"
                  className={`tft-skill-btn ${sk.id}`}
                  disabled={!skillAllowed || gold < sk.cost}
                  onClick={() => onSkill(sk.id)}
                  title={sk.desc}
                >
                  <SkillGlyph skill={sk.id} />
                  <span>{sk.name}</span>
                  <b>{sk.cost}金</b>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="tft-empty">本场对决已结算，等待其他战区…</div>
      )}
    </motion.section>
  );
}
