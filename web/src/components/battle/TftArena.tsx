import { useEffect, useState } from 'react';
import { useTftStore } from '@/store/useTftStore';
import { useGameStore } from '@/store/useGameStore';

export function TftArena({ onExit }: { onExit: () => void }) {
  const dust = useGameStore((s) => s.getDust());
  const { connected, queue, lobby, serverOffset, error, connect, disconnect, joinQueue, cancelQueue, act } =
    useTftStore();
  const [now, setNow] = useState(() => Date.now());
  const [selectedMode, setSelectedMode] = useState<'free' | 'bounty'>('free');

  useEffect(() => {
    connect();
    return () => disconnect();
  }, [connect, disconnect]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const remainSec = lobby?.deadline ? Math.max(0, Math.ceil((lobby.deadline - (now + serverOffset)) / 1000)) : 0;

  if (!lobby && !queue) {
    return (
      <div className="tft-lobby-wrap">
        <div className="tft-hero-card">
          <div className="tft-hero-badge">8 人云顶捉对淘汰 · 双轴羁绊 · 海克斯强化</div>
          <h2>闽都之战</h2>
          <p>
            100 初始血量 · 金币利息与连胜赏金 · 5 格商店 D 牌合 ★★ / ★★★ · 每阶段两两捉对厮杀，存活至最后吃鸡！
          </p>
          <div className="tft-mode-grid">
            <button
              type="button"
              className={`tft-mode-card ${selectedMode === 'free' ? 'is-selected' : ''}`}
              onClick={() => setSelectedMode('free')}
            >
              <strong>免费娱乐场</strong>
              <span>0 坊巷尘入场</span>
              <small>第 1 名 +60 尘 / 前 4 吃分 +25~45 尘</small>
            </button>
            <button
              type="button"
              className={`tft-mode-card ${selectedMode === 'bounty' ? 'is-selected' : ''}`}
              onClick={() => setSelectedMode('bounty')}
            >
              <strong>50 尘赏金场</strong>
              <span>400 尘总奖池（当前 {dust} 尘）</span>
              <small>前 4 瓜分：180 / 100 / 80 / 40 尘</small>
            </button>
          </div>
          <div className="tft-lobby-actions">
            <button
              type="button"
              className="battle-primary-btn"
              disabled={!connected || (selectedMode === 'bounty' && dust < 50)}
              onClick={() => void joinQueue(selectedMode, false)}
            >
              {selectedMode === 'bounty' ? '押 50 尘匹配 8 人局' : '免费匹配 8 人局'}
            </button>
            <button
              type="button"
              className="battle-text-btn"
              disabled={!connected || (selectedMode === 'bounty' && dust < 50)}
              onClick={() => void joinQueue(selectedMode, true)}
            >
              单人秒开（AI 补齐 8 席）
            </button>
            <button type="button" className="battle-text-btn" onClick={onExit}>
              切回 1v1
            </button>
          </div>
          {error && <div className="tft-err">{error}</div>}
        </div>
      </div>
    );
  }

  if (queue && !lobby) {
    return (
      <div className="tft-lobby-wrap">
        <div className="tft-hero-card">
          <h3>正在匹配「闽都之战」({queue.mode === 'bounty' ? '50尘赏金场' : '免费娱乐场'})</h3>
          <p>
            当前真人人数：<b>{queue.count} / 8</b>（25 秒后自动由智能弈士补齐 8 席开局）
          </p>
          <div className="tft-lobby-actions">
            <button type="button" className="battle-primary-btn" onClick={() => void joinQueue(queue.mode, true)}>
              立即补 AI 开局
            </button>
            <button type="button" className="battle-text-btn" onClick={() => void cancelQueue()}>
              取消匹配
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!lobby || !lobby.me) return null;
  const me = lobby.me;
  const sortedSeats = [...lobby.seats].sort((a, b) => {
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    if (a.eliminated && b.eliminated) return a.rank - b.rank;
    return b.hp - a.hp;
  });

  const combatRoom = lobby.combat?.room;
  const combatQ = combatRoom?.current;
  const combatMe = combatRoom?.players[combatRoom.you];
  const isMyTurn = combatQ && combatMe && combatQ.turnPlayerId === combatMe.playerId;

  return (
    <div className="tft-arena">
      {/* Top Status Strip */}
      <div className="tft-topbar">
        <div className="tft-topbar-left">
          <span className="tft-stage-pill">第 {lobby.stage} 阶段</span>
          <span className="tft-phase-pill">
            {lobby.phase === 'augment'
              ? '海克斯强化'
              : lobby.phase === 'prep'
                ? '备战与D牌'
                : lobby.phase === 'combat'
                  ? '捉对厮杀'
                  : '终局结算'}
          </span>
          {!lobby.finished && <span className="tft-timer">{remainSec}s</span>}
          {lobby.portal && (
            <span className="tft-portal-chip" title={lobby.portal.desc}>
              城邦：{lobby.portal.name}
            </span>
          )}
        </div>
        <div className="tft-topbar-right">
          <span>HP <b>{me.hp}</b></span>
          <span>金币 <b>{me.gold}</b></span>
          <span>人口 <b>{me.board.length}/{me.level}</b></span>
          <span>{me.streak > 0 ? `${me.streak}连胜` : me.streak < 0 ? `${-me.streak}连败` : '平稳'}</span>
        </div>
      </div>

      <div className="tft-main-grid">
        {/* Left: 8-Player HP Standings */}
        <aside className="tft-standings">
          <h4>8 席战况</h4>
          <div className="tft-seat-list">
            {sortedSeats.map((s) => (
              <div
                key={s.playerId}
                className={`tft-seat-row ${s.index === lobby.youSeat ? 'is-me' : ''} ${s.eliminated ? 'is-out' : ''}`}
              >
                <span className="tft-seat-name">
                  {s.eliminated ? `#${s.rank}` : '●'} {s.name}
                </span>
                <span className="tft-seat-hp">{s.eliminated ? '淘汰' : `${s.hp} HP`}</span>
              </div>
            ))}
          </div>

          <div className="tft-synergy-box">
            <h4>双轴羁绊 ({me.activeSynergies?.length ?? 0})</h4>
            <div className="tft-syn-list">
              {(me.activeSynergies ?? []).map((syn) => (
                <div key={syn.id} className={`tft-syn-pill tier-${syn.tier ?? 'bronze'}`} title={syn.desc}>
                  <b>{syn.name}</b>
                  <span>{syn.isCombo ? '合鸣' : `${syn.count}/${syn.level}`}</span>
                </div>
              ))}
              {(me.activeSynergies ?? []).length === 0 && (
                <small className="tft-muted">上阵 ≥2 张同特质/职业卡牌激活羁绊</small>
              )}
            </div>
          </div>
        </aside>

        {/* Center: Phase Workspace */}
        <section className="tft-workspace">
          {lobby.phase === 'augment' && lobby.augment && (
            <div className="tft-augment-panel">
              <h3>选择海克斯强化 ({lobby.augment.tier === 'prismatic' ? '棱彩' : lobby.augment.tier === 'gold' ? '黄金' : '白银'})</h3>
              <div className="tft-aug-grid">
                {lobby.augment.choices.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`tft-aug-card tier-${c.tier}`}
                    onClick={() => void act('augment', { augmentId: c.id })}
                  >
                    <strong>{c.name}</strong>
                    <span>{c.desc}</span>
                  </button>
                ))}
              </div>
              {!lobby.augment.rerolled && (
                <button type="button" className="battle-text-btn" onClick={() => void act('rerollAugment')}>
                  刷新一次海克斯
                </button>
              )}
            </div>
          )}

          {lobby.phase === 'prep' && (
            <div className="tft-prep-panel">
              <div className="tft-section">
                <div className="tft-section-head">
                  <h4>出战阵容 ({me.board.length}/{me.level}) · 点击下阵</h4>
                  <button
                    type="button"
                    className="battle-primary-btn"
                    disabled={me.ready}
                    onClick={() => void act('ready')}
                  >
                    {me.ready ? '已就绪，等待开战…' : '准备就绪'}
                  </button>
                </div>
                <div className="tft-unit-row">
                  {me.board.map((u) => (
                    <div key={u.instanceId} className={`tft-unit-card star-${u.star}`}>
                      <button type="button" className="tft-unit-main" onClick={() => void act('toggle', { instanceId: u.instanceId })}>
                        <span className="tft-stars">{'★'.repeat(u.star)}</span>
                        <b>{u.name}</b>
                        <small>{u.tags.join('·')}</small>
                      </button>
                      <button type="button" className="tft-sell-btn" onClick={() => void act('sell', { instanceId: u.instanceId })}>
                        卖+{u.cost * u.star}G
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="tft-section">
                <h4>备战席 ({me.bench.length}/8) · 点击上阵</h4>
                <div className="tft-unit-row">
                  {me.bench.map((u) => (
                    <div key={u.instanceId} className={`tft-unit-card star-${u.star}`}>
                      <button type="button" className="tft-unit-main" onClick={() => void act('toggle', { instanceId: u.instanceId })}>
                        <span className="tft-stars">{'★'.repeat(u.star)}</span>
                        <b>{u.name}</b>
                        <small>{u.tags.join('·')}</small>
                      </button>
                      <button type="button" className="tft-sell-btn" onClick={() => void act('sell', { instanceId: u.instanceId })}>
                        卖+{u.cost * u.star}G
                      </button>
                    </div>
                  ))}
                  {me.bench.length === 0 && <small className="tft-muted">空</small>}
                </div>
              </div>

              <div className="tft-section">
                <div className="tft-section-head">
                  <h4>弈子商店（3 同名自动合 ★）</h4>
                  <div className="tft-shop-controls">
                    <button type="button" className="battle-text-btn" onClick={() => void act('reroll')}>
                      D牌刷新 (2G)
                    </button>
                    <button type="button" className="battle-text-btn" onClick={() => void act('level')}>
                      买经验升级 ({me.xp}/{me.xpNext || 'MAX'} · 4G)
                    </button>
                  </div>
                </div>
                <div className="tft-shop-row">
                  {me.shop.map((o, idx) => (
                    <button
                      key={`${o.cardDefId}-${idx}`}
                      type="button"
                      disabled={o.bought || me.gold < o.cost}
                      className={`tft-shop-card rarity-${o.rarity.toLowerCase()} ${o.bought ? 'is-bought' : ''}`}
                      onClick={() => void act('buy', { offerIndex: idx })}
                    >
                      <span className="tft-shop-cost">{o.cost}G</span>
                      <b>{o.name}</b>
                      <small>{o.tags.join('·')}</small>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {lobby.phase === 'combat' && combatRoom && (
            <div className="tft-combat-panel">
              <div className="tft-combat-vs">
                <span>{combatRoom.players[0].name} <b>{combatRoom.players[0].score}</b></span>
                <span>VS {lobby.combat?.ghostOf !== undefined && lobby.combat.ghostOf >= 0 ? '👻幻影' : ''}</span>
                <span><b>{combatRoom.players[1].score}</b> {combatRoom.players[1].name}</span>
              </div>
              {combatQ ? (
                <div className={`tft-question-card ${combatQ.sabotaged ? 'is-sabotaged' : ''}`}>
                  <div className="tft-q-meta">
                    <span>{combatQ.categoryLabel}</span>
                    <span>{isMyTurn ? '轮到你作答' : '对手作答中…'}</span>
                  </div>
                  {combatQ.event && (
                    <div className="tft-event-pill">
                      {combatQ.event.name}：{combatQ.event.desc}
                    </div>
                  )}
                  <h3>{combatQ.stem}</h3>
                  <div className="tft-options">
                    {combatQ.options.map((opt, idx) => {
                      const elim = combatQ.eliminated?.includes(idx);
                      const picked = combatQ.selected === idx;
                      const isRight = combatQ.correctIndex === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={!isMyTurn || elim || combatQ.selected !== undefined}
                          className={`tft-opt ${elim ? 'is-elim' : ''} ${picked ? 'is-picked' : ''} ${isRight ? 'is-right' : ''}`}
                          onClick={() => void act('answer', { questionId: combatQ.id, option: idx })}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {combatMe && (
                    <div className="tft-skills">
                      <button
                        type="button"
                        disabled={!isMyTurn || combatMe.breakCharges === 0 || combatQ.selected !== undefined}
                        onClick={() => void act('skill', { skill: 'break' })}
                      >
                        破局 ({combatMe.breakCharges ?? 0})
                      </button>
                      <button
                        type="button"
                        disabled={!isMyTurn || combatMe.swapCharges === 0 || combatQ.selected !== undefined}
                        onClick={() => void act('skill', { skill: 'swap' })}
                      >
                        换题 ({combatMe.swapCharges ?? 0})
                      </button>
                      <button
                        type="button"
                        disabled={!isMyTurn || combatMe.wagerCharges === 0 || combatQ.usedWager || combatQ.selected !== undefined}
                        onClick={() => void act('skill', { skill: 'wager' })}
                      >
                        {combatQ.usedWager ? '已加注×1.6' : `加注 (${combatMe.wagerCharges ?? 0})`}
                      </button>
                      <button
                        type="button"
                        disabled={(combatMe.sabotageCharges ?? 0) === 0}
                        onClick={() => void act('skill', { skill: 'sabotage' })}
                      >
                        干扰 ({combatMe.sabotageCharges ?? 0})
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="tft-muted">正在结算本阶段伤害…</div>
              )}
            </div>
          )}

          {(lobby.phase === 'finished' || me.eliminated) && (
            <div className="tft-finish-panel">
              <h3>{me.rank === 1 ? '大吉大利，闽都吃鸡！' : `本局第 ${me.rank} 名`}</h3>
              <p>
                获得奖励：<b>+{me.rewardDust} 坊巷尘</b> · <b>+{me.rewardScore} 月榜积分</b>
              </p>
              <button type="button" className="battle-primary-btn" onClick={() => void act('leave')}>
                返回闽都之战大厅
              </button>
            </div>
          )}

          {error && <div className="tft-err">{error}</div>}
        </section>
      </div>
    </div>
  );
}
