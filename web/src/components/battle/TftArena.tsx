import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useTftStore } from '@/store/useTftStore';
import { useGameStore } from '@/store/useGameStore';
import type { TftLobbyView, TftSeat, TftUnit } from '@/api/battle';
import { SPRING_UI, battleHaptic, usePrefersReducedMotion } from './battleMotion';
import { emitBattleVfx } from './BattleVfxCanvas';
import { emitBanner, emitScreenImpact, VictoryConfetti } from './BattleFxLayer';
import { battleSfx } from './battleSfx';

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
  } = useTftStore();

  const [now, setNow] = useState(() => Date.now());
  const [selectedMode, setSelectedMode] = useState<'free' | 'bounty'>('free');
  const [showStandings, setShowStandings] = useState(false);
  const [showSynergyDetail, setShowSynergyDetail] = useState(false);
  const [showSurrenderConfirm, setShowSurrenderConfirm] = useState(false);

  const prevLobbyRef = useRef<TftLobbyView | null>(null);
  const prevQuestionIdRef = useRef<string | null>(null);

  useEffect(() => {
    connect();
    return () => disconnect();
  }, [connect, disconnect]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  // Snapshot Diff 驱动高张力粒子/震动/横幅/音效
  useEffect(() => {
    const prev = prevLobbyRef.current;
    prevLobbyRef.current = lobby;
    if (!lobby || !lobby.me) {
      prevQuestionIdRef.current = null;
      return;
    }

    const me = lobby.me;
    const prevMe = prev?.matchId === lobby.matchId ? prev.me : undefined;

    if (!prev || prev.matchId !== lobby.matchId) {
      if (lobby.portal) {
        emitBanner({
          title: `传送门 · ${lobby.portal.name}`,
          sub: lobby.portal.desc,
          tone: 'jade',
        });
      }
      return;
    }

    // 1) 2★ / 3★ 合成星爆检测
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

      // 2) 新跨轴组合技或棱彩羁绊激活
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

      // 3) 扣血受击 / 淘汰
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

    // 4) 终局吃鸡盛典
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

    // 5) 战斗答题连击与答对检测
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
    prevQuestionIdRef.current = room?.current?.id ?? null;
  }, [lobby]);

  const remainSec = lobby?.deadline ? Math.max(0, Math.ceil((lobby.deadline - (now + serverOffset)) / 1000)) : 0;
  const maxStageSec = lobby?.phase === 'prep' ? 25 : lobby?.phase === 'augment' ? 14 : 18;
  const timerPct = Math.max(0, Math.min(100, (remainSec / maxStageSec) * 100));

  const ownedCardCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!lobby?.me) return map;
    [...lobby.me.board, ...lobby.me.bench].forEach((u) => {
      map.set(u.cardDefId, (map.get(u.cardDefId) ?? 0) + (u.star === 1 ? 1 : u.star === 2 ? 3 : 9));
    });
    return map;
  }, [lobby]);

  // 1. 极简竞技大厅
  if (!lobby && !queue) {
    return (
      <div className="tft-lobby-wrap">
        <motion.div
          className="tft-hero-card"
          initial={reduced ? false : { opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={SPRING_UI}
        >
          <div className="tft-hero-badge">8 人云顶捉对淘汰 · 双轴羁绊 · 三星觉醒</div>
          <h2>闽都之战</h2>
          <p className="tft-hero-sub">
            100 HP 起步 · 商店 D 牌升星 · 淘汰至最后 1 人登顶
          </p>

          <div className="tft-mode-cards">
            <button
              type="button"
              className={`tft-mode-card ${selectedMode === 'free' ? 'active' : ''}`}
              onClick={() => {
                battleHaptic.tap();
                setSelectedMode('free');
              }}
            >
              <strong>免费娱乐场</strong>
              <span className="tft-mode-entry">0 尘入场</span>
              <small>冠军 60 尘 · 前四保底 25 尘</small>
            </button>
            <button
              type="button"
              className={`tft-mode-card bounty ${selectedMode === 'bounty' ? 'active' : ''}`}
              onClick={() => {
                battleHaptic.tap();
                setSelectedMode('bounty');
              }}
            >
              <strong>50 尘赏金场</strong>
              <span className="tft-mode-entry">50 尘 · 当前 {dust} 尘</span>
              <small>400 尘奖池 · 冠军独享 180 尘</small>
            </button>
          </div>

          <div className="tft-lobby-actions">
            <button
              type="button"
              className="tft-primary-btn"
              disabled={selectedMode === 'bounty' && dust < 50}
              onClick={() => {
                battleHaptic.accent();
                void joinQueue(selectedMode, false);
              }}
            >
              {selectedMode === 'bounty' && dust < 50 ? '尘埃不足 50' : '开始 8 人匹配'}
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
              返回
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
          className="tft-hero-card"
          initial={reduced ? false : { opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING_UI}
        >
          <div className="tft-hero-badge">{queue.mode === 'bounty' ? '50 尘赏金场' : '免费娱乐场'}</div>
          <h2>正在集结 8 位棋手</h2>
          <p className="tft-queue-stat">
            当前 <b>{queue.count}</b> / 8 人 · {queueLeft}s 后自动补齐 AI 弈士
          </p>
          <div className="tft-lobby-actions">
            <button type="button" className="tft-primary-btn" onClick={() => void joinQueue(queue.mode, true)}>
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
          className={`tft-finish-card ${isChamp ? 'champion' : ''}`}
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
          <button
            type="button"
            className="tft-primary-btn"
            onClick={() => {
              void act('leave');
              onExit();
            }}
          >
            返回大厅
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="tft-arena">
      {/* 紧凑单行 HUD 顶栏 */}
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
          <span className={`tft-hp-pill ${me.hp <= 25 ? 'danger' : ''}`}>HP {me.hp}</span>
          <span className="tft-gold-pill">{me.gold} 金</span>
          <span className="tft-pop-pill">
            {me.board.length}/{me.level} 人口
          </span>
          {me.streak !== 0 && (
            <span className={`tft-streak-pill ${me.streak > 0 ? 'win' : 'lose'}`}>
              {me.streak > 0 ? `连胜 ${me.streak}` : `连败 ${Math.abs(me.streak)}`}
            </span>
          )}
          <button
            type="button"
            className={`tft-hud-toggle ${showStandings ? 'active' : ''}`}
            onClick={() => setShowStandings((v) => !v)}
          >
            战况 ({aliveCount}/8)
          </button>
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

      {!connected && <div className="tft-banner-warn">实时连接重连中…</div>}
      {error && <div className="tft-error">{error}</div>}

      {/* 折叠式 8 人战况抽屉 */}
      <AnimatePresence>
        {showStandings && (
          <motion.section
            className="tft-standings-drawer"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={SPRING_UI}
          >
            {sortedSeats.map((s) => (
              <div key={s.index} className={`tft-seat-chip ${s.index === me.index ? 'me' : ''} ${s.eliminated ? 'dead' : ''}`}>
                <span className="seat-name">
                  {s.name}
                  {s.ready && lobby.phase === 'prep' ? ' ✓' : ''}
                </span>
                <span className="seat-hp">{s.eliminated ? `#${s.rank}` : `${s.hp}`}</span>
              </div>
            ))}
          </motion.section>
        )}
      </AnimatePresence>

      {/* 紧凑双轴羁绊胶囊带（点击展开详情） */}
      {me.activeSynergies.length > 0 && (
        <section className="tft-synergy-strip">
          <div className="tft-synergy-pills">
            {me.activeSynergies.map((syn) => (
              <button
                key={syn.id}
                type="button"
                className={`tft-syn-pill tier-${syn.tier} ${syn.isCombo ? 'combo' : ''}`}
                onClick={() => setShowSynergyDetail((v) => !v)}
              >
                <span>{syn.name}</span>
                <b>{syn.count}</b>
              </button>
            ))}
          </div>
          {showSynergyDetail && (
            <div className="tft-synergy-detail-grid">
              {me.activeSynergies.map((syn) => (
                <div key={syn.id} className={`tft-syn-detail-item tier-${syn.tier}`}>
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
        <section className="tft-stage-card tft-augment-box">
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

      {/* 主舞台：备战棋盘 + 极简底部商店 Dock */}
      {lobby.phase === 'prep' && (
        <div className="tft-prep-stage">
          <section className="tft-stage-card">
            <div className="tft-board-head">
              <span>上阵阵容 ({me.board.length}/{me.level})</span>
              <div className="tft-board-actions">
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
            </div>

            <div className="tft-unit-row">
              <AnimatePresence mode="popLayout">
                {me.board.map((u) => (
                  <TftUnitChip
                    key={u.instanceId}
                    unit={u}
                    reduced={reduced}
                    onToggle={() => void act('toggle', { instanceId: u.instanceId })}
                    onSell={() => void act('sell', { instanceId: u.instanceId })}
                  />
                ))}
              </AnimatePresence>
              {me.board.length === 0 && <div className="tft-empty">点击下方商店购入弈子并上阵</div>}
            </div>

            {me.bench.length > 0 && (
              <>
                <div className="tft-bench-label">备战席 ({me.bench.length}/8)</div>
                <div className="tft-unit-row bench">
                  <AnimatePresence mode="popLayout">
                    {me.bench.map((u) => (
                      <TftUnitChip
                        key={u.instanceId}
                        unit={u}
                        reduced={reduced}
                        onToggle={() => void act('toggle', { instanceId: u.instanceId })}
                        onSell={() => void act('sell', { instanceId: u.instanceId })}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              </>
            )}
          </section>

          {/* 底部极简商店 Dock */}
          <section className="tft-shop-dock">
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
                <span>D 刷新</span>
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
                <span>{me.level >= 7 ? '已满级' : `升级 Lv.${me.level}`}</span>
                <b>{me.level >= 7 ? `${me.xp}/${me.xpNext}` : '4 金'}</b>
              </button>
            </div>

            <div className="tft-shop-grid">
              {me.shop.map((offer, idx) => {
                const owned = ownedCardCounts.get(offer.cardDefId) ?? 0;
                const canMerge = !offer.bought && owned >= 2;
                const pairHint = !offer.bought && owned === 1;
                return (
                  <button
                    key={`${offer.cardDefId}-${idx}`}
                    type="button"
                    className={`tft-shop-card rarity-${offer.rarity} ${offer.bought ? 'bought' : ''} ${canMerge ? 'merge-ready' : pairHint ? 'pair-hint' : ''}`}
                    disabled={offer.bought || me.gold < offer.cost}
                    onClick={() => {
                      battleHaptic.tap();
                      battleSfx.buy();
                      void act('buy', { offerIndex: idx });
                    }}
                  >
                    {canMerge && <span className="tft-merge-tag">可升星!</span>}
                    {pairHint && <span className="tft-pair-tag">已有1</span>}
                    <div className="tft-shop-head">
                      <strong>{offer.name}</strong>
                      <span>{offer.cost}金</span>
                    </div>
                    <small>{offer.tags.join(' · ')}</small>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 主舞台：捉对战斗期 */}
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

function TftUnitChip({
  unit,
  reduced,
  onToggle,
  onSell,
}: {
  unit: TftUnit;
  reduced: boolean;
  onToggle: () => void;
  onSell: () => void;
}) {
  return (
    <motion.div
      layout={!reduced}
      initial={reduced ? false : { opacity: 0, scale: 0.84 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
      transition={SPRING_UI}
      className={`tft-unit-chip star-${unit.star} rarity-${unit.rarity}`}
    >
      <button type="button" className="tft-unit-main" onClick={onToggle}>
        <span className="stars">{'★'.repeat(unit.star)}</span>
        <strong>{unit.name}</strong>
        <small>{unit.tags.slice(0, 2).join('·')}</small>
      </button>
      <button type="button" className="tft-unit-sell" onClick={onSell} title={`出售 +${unit.cost} 金`}>
        卖
      </button>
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
  const ghostLabel = combat.ghostOf >= 0 ? ` · ${seats[combat.ghostOf]?.name ?? ''}镜像` : '';

  return (
    <motion.section
      className="tft-stage-card tft-combat-stage"
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING_UI}
    >
      <div className="tft-vs-bar">
        <div className="tft-vs-side you">
          <strong>{mePlayer.name}</strong>
          <b>{mePlayer.score}</b>
        </div>
        <div className="tft-vs-mid">
          <span>VS</span>
          <small>{ghostLabel || `第 ${room.round} 题`}</small>
        </div>
        <div className="tft-vs-side opp">
          <b>{oppPlayer.score}</b>
          <strong>{oppPlayer.name}</strong>
        </div>
      </div>

      {q ? (
        <div className={`tft-question-box ${q.sabotaged ? 'sabotaged' : ''}`}>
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
                  disabled={revealed || q.selected !== undefined || elim}
                  whileTap={revealed || elim || reduced ? undefined : { scale: 0.97 }}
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
            {SKILL_META.map((sk) => (
              <button
                key={sk.id}
                type="button"
                className={`tft-skill-btn ${sk.id}`}
                disabled={revealed || gold < sk.cost}
                onClick={() => onSkill(sk.id)}
                title={sk.desc}
              >
                <span>{sk.name}</span>
                <b>{sk.cost}金</b>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="tft-empty">本场对决已结算，等待其他战区…</div>
      )}
    </motion.section>
  );
}
