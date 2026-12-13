import { AnimatePresence, motion } from 'framer-motion';
import { cardThumbUrl, getCard } from '@/data/cards';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { CardHoloLayers } from '@/components/ui/CardHoloLayers';
import { RARITY_FX, foilFinish, hasFoil } from '@/components/ui/rarityFx';
import type { Rarity } from '@/types';
import type { TftSeat } from '@/api/battle';
import { SPRING_UI, usePrefersReducedMotion } from './battleMotion';

export interface SynergyVisualMeta {
  id: string;
  label: string;
  color: string;
  path: string;
}

export const SYNERGY_VISUAL: Record<string, SynergyVisualMeta> = {
  // 8 大城邦起源
  food: {
    id: 'food',
    label: '食韵',
    color: '#D97706',
    path: 'M5 12h14M6 12a6 6 0 0 0 12 0M8 8c0-1.5 1-2 1-3.5M12 8c0-1.5 1-2 1-3.5M16 8c0-1.5 1-2 1-3.5M9 19h6',
  },
  elegance: {
    id: 'elegance',
    label: '风雅',
    color: '#7C5CBF',
    path: 'M12 4C8 4 5 7.5 5 11.5c0 4 7 8.5 7 8.5s7-4.5 7-8.5C19 7.5 16 4 12 4zm0 4.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  },
  heroes: {
    id: 'heroes',
    label: '名士',
    color: '#0E7C74',
    path: 'M12 3l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z',
  },
  scenery: {
    id: 'scenery',
    label: '山水',
    color: '#0284C7',
    path: 'M3 18l5.5-8 4 5.5 3-4 5.5 6.5H3zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  },
  temple: {
    id: 'temple',
    label: '古刹',
    color: '#B45309',
    path: 'M12 3L4 8h16L12 3zm-6 5v9m4-9v9m4-9v9m4-9v9M3 19h18',
  },
  sanfang: {
    id: 'sanfang',
    label: '坊巷',
    color: '#C9A227',
    path: 'M4 10l8-5 8 5v9H4v-9zm5 9v-5h6v5',
  },
  minriver: {
    id: 'minriver',
    label: '江海',
    color: '#0D9488',
    path: 'M3 10c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 15c2-2 4-2 6 0s4 2 6 0 4-2 6 0',
  },
  folk: {
    id: 'folk',
    label: '民俗',
    color: '#E11D48',
    path: 'M12 3v3m-4 2h8a3 3 0 0 1 3 3v3a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-3a3 3 0 0 1 3-3zm4 10v3',
  },
  // 5 大职业
  scholar: {
    id: 'scholar',
    label: '学者',
    color: '#2563EB',
    path: 'M4 6.5A2.5 2.5 0 0 1 6.5 4H12v15H6.5A2.5 2.5 0 0 0 4 21.5V6.5zm16 0A2.5 2.5 0 0 0 17.5 4H12v15h5.5a2.5 2.5 0 0 1 2.5 2.5V6.5z',
  },
  artisan: {
    id: 'artisan',
    label: '巧匠',
    color: '#D97706',
    path: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2-2 2.3-2.3z',
  },
  guardian: {
    id: 'guardian',
    label: '守护',
    color: '#0E7C74',
    path: 'M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z',
  },
  merchant: {
    id: 'merchant',
    label: '商贾',
    color: '#C9A227',
    path: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm-2.5 5.5h5v5h-5v-5z',
  },
  oracle: {
    id: 'oracle',
    label: '灵媒',
    color: '#9333EA',
    path: 'M2.5 12S6.5 6 12 6s9.5 6 9.5 6-4 6-9.5 6-9.5-6-9.5-6zm9.5 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  },
  // 6 大跨轴组合技
  combo_fangxiang_food: {
    id: 'combo_fangxiang_food',
    label: '坊巷食街',
    color: '#D97706',
    path: 'M12 3l2.5 4.5L19 9l-3.5 3.5.8 5L12 15l-4.3 2.5.8-5L5 9l4.5-1.5L12 3z',
  },
  combo_temple_elegance: {
    id: 'combo_temple_elegance',
    label: '禅茶一味',
    color: '#7C5CBF',
    path: 'M12 4c3 3 5 6 5 9a5 5 0 1 1-10 0c0-3 2-6 5-9z',
  },
  combo_heroes_minriver: {
    id: 'combo_heroes_minriver',
    label: '船政雄风',
    color: '#0E7C74',
    path: 'M3 16l9-12 9 12H3zm9-7v7',
  },
  combo_scenery_folk: {
    id: 'combo_scenery_folk',
    label: '福山福水',
    color: '#0284C7',
    path: 'M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9zm0 4v10m-5-5h10',
  },
  combo_pinduoduo: {
    id: 'combo_pinduoduo',
    label: '百花齐放',
    color: '#EC4899',
    path: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 4v3m0 10v3M4 12h3m10 0h3',
  },
  combo_lone_wolf: {
    id: 'combo_lone_wolf',
    label: '孤勇者',
    color: '#B03A2E',
    path: 'M12 3l6 7-2 9H8L6 10l6-7z',
  },
};

export function SynergyIcon({ id, size = 14 }: { id: string; size?: number }) {
  const meta = SYNERGY_VISUAL[id] ?? {
    id,
    label: id,
    color: '#6B6B70',
    path: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={meta.path} />
    </svg>
  );
}

export function SynergyEmblem({
  id,
  name,
  count,
  tier = 'bronze',
  isCombo,
  desc,
  active,
  onClick,
}: {
  id: string;
  name?: string;
  count?: number;
  tier?: 'bronze' | 'gold' | 'prismatic' | 'combo' | string;
  isCombo?: boolean;
  desc?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const visual = SYNERGY_VISUAL[id];
  const displayName = name || visual?.label || id;
  const targetMax = isCombo || tier === 'combo' ? 2 : tier === 'prismatic' ? 6 : tier === 'gold' ? 4 : 2;
  const filledPips = count !== undefined ? Math.min(3, count >= 6 ? 3 : count >= 4 ? 2 : count >= 2 ? 1 : 0) : 0;

  return (
    <button
      type="button"
      className={`bv-syn-emblem tier-${tier} ${isCombo ? 'combo' : ''} ${active ? 'active' : ''}`}
      onClick={onClick}
      title={desc ? `${displayName}：${desc}` : displayName}
      style={{ '--syn-color': visual?.color ?? '#0E7C74' } as React.CSSProperties}
    >
      <span className="bv-syn-hex">
        <SynergyIcon id={id} size={13} />
      </span>
      <span className="bv-syn-info">
        <span className="bv-syn-name">{displayName}</span>
        {count !== undefined && (
          <span className="bv-syn-pips" aria-label={`${count}/${targetMax}`}>
            {[0, 1, 2].map((i) => (
              <i key={i} className={i < filledPips ? 'on' : ''} />
            ))}
            <b>{count}</b>
          </span>
        )}
      </span>
    </button>
  );
}

export function computeUnitPower(rarity: string, star = 1): number {
  const base =
    rarity === 'UR' ? 60 : rarity === 'SSR' ? 40 : rarity === 'SR' ? 26 : rarity === 'R' ? 16 : 10;
  if (star >= 3) return Math.floor((base * 32) / 10);
  if (star === 2) return Math.floor((base * 18) / 10);
  return base;
}

export function rarityPassiveLabel(rarity: string, star = 1): string | null {
  if (star >= 3) return '三星·暴击重击';
  if (star === 2) return '二星·初分+破局';
  if (rarity === 'UR') return '免错·压制';
  if (rarity === 'SSR') return '暴击·护盾';
  if (rarity === 'SR') return '双技充能';
  return null;
}

/** 复用抽卡真实卡面结构（CardFace + CardHoloLayers）的可交互对局卡 */
export function TacticalCardTile({
  cardDefId,
  name,
  rarity,
  tags,
  star,
  power,
  cost,
  bought,
  mergeHint,
  onPrimary,
  onSell,
  onInspect,
  compact = false,
}: {
  cardDefId: string;
  name: string;
  rarity: string;
  tags: string[];
  star?: number;
  power?: number;
  cost?: number;
  bought?: boolean;
  mergeHint?: 'merge' | 'pair';
  onPrimary?: () => void;
  onSell?: () => void;
  onInspect?: () => void;
  compact?: boolean;
}) {
  const def = getCard(cardDefId);
  const safeRarity = (def?.rarity ?? (rarity as Rarity)) || 'N';
  const fx = RARITY_FX[safeRarity] ?? RARITY_FX.N;
  const displayName = def?.name ?? name;
  const artSrc = def ? cardThumbUrl(def) : undefined;
  const displayPower = power ?? computeUnitPower(safeRarity, star ?? 1);
  const passiveText = rarityPassiveLabel(safeRarity, star ?? 1);

  return (
    <div
      className={`bv-card-tile rarity-${safeRarity} ${star ? `star-${star}` : ''} ${bought ? 'is-bought' : ''} ${mergeHint === 'merge' ? 'merge-ready' : mergeHint === 'pair' ? 'pair-hint' : ''} ${compact ? 'compact' : ''}`}
      style={{ '--card-accent': fx.accent } as React.CSSProperties}
    >
      {/* 顶部悬浮角标：星级皇冠 / 费用晶石 + 放大镜 */}
      <div className="bv-card-float-top">
        {star && star > 0 ? (
          <span className={`bv-star-crown s${star}`} aria-label={`${star}星`}>
            {'★'.repeat(star)}
          </span>
        ) : cost !== undefined ? (
          <span className="bv-cost-gem">{cost}金</span>
        ) : (
          <span />
        )}
        {onInspect && def && (
          <button
            type="button"
            className="bv-inspect-btn"
            aria-label={`查看 ${displayName} 卡面`}
            onClick={(e) => {
              e.stopPropagation();
              onInspect();
            }}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
          </button>
        )}
      </div>

      {mergeHint === 'merge' && <span className="bv-merge-pill">可升星!</span>}
      {mergeHint === 'pair' && <span className="bv-pair-pill">差1张</span>}

      {/* 点击主卡面区域触发购入 / 上下阵 */}
      <button
        type="button"
        className="bv-card-face-btn"
        disabled={bought}
        onClick={onPrimary}
      >
        <div className="bv-card-head">
          <span className="bv-card-title">{displayName}</span>
          <RarityBadge rarity={safeRarity} />
        </div>

        <div className="bv-card-art-frame">
          {artSrc ? (
            <img src={artSrc} alt={displayName} loading="lazy" decoding="async" draggable={false} />
          ) : (
            <div className="bv-card-art-fallback">{displayName.slice(0, 2)}</div>
          )}
          {hasFoil(safeRarity) && (
            <CardHoloLayers
              rarity={safeRarity}
              finish={foilFinish(safeRarity)}
              intensity={safeRarity === 'UR' ? 1 : 0.75}
            />
          )}
          <span className="bv-power-badge" title={`战力 ${displayPower}`}>
            ⚔ {displayPower}
          </span>
          {passiveText && <span className={`bv-passive-pill rarity-${safeRarity} star-${star ?? 1}`}>{passiveText}</span>}
        </div>

        {/* 底部纯图形羁绊小徽章（绝不显示英文 tag ID） */}
        <div className="bv-card-syn-row">
          {tags.slice(0, 3).map((t) => {
            const vm = SYNERGY_VISUAL[t];
            return (
              <span
                key={t}
                className="bv-mini-syn"
                style={{ color: vm?.color ?? '#6B6B70' }}
                title={vm?.label ?? t}
              >
                <SynergyIcon id={t} size={11} />
                <em>{vm?.label ?? ''}</em>
              </span>
            );
          })}
        </div>
      </button>

      {onSell && (
        <button
          type="button"
          className="bv-sell-chip"
          onClick={(e) => {
            e.stopPropagation();
            onSell();
          }}
          title="出售弈子换取金币"
        >
          售出
        </button>
      )}
    </div>
  );
}

/** 抽卡原画质感卡面放大弹窗 */
export function CardInspectModal({
  cardDefId,
  onClose,
}: {
  cardDefId: string | null;
  onClose: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const def = cardDefId ? getCard(cardDefId) : undefined;
  const fx = def ? RARITY_FX[def.rarity] : null;

  return (
    <AnimatePresence>
      {def && fx && (
        <motion.div
          className="bv-inspect-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            className="bv-inspect-card"
            style={{ borderColor: fx.accent }}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
            transition={SPRING_UI}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bv-inspect-head">
              <strong>{def.name}</strong>
              <RarityBadge rarity={def.rarity} />
            </div>
            <div className="bv-inspect-art">
              <img src={def.artUrl} alt={def.name} draggable={false} />
              {hasFoil(def.rarity) && (
                <CardHoloLayers rarity={def.rarity} finish={foilFinish(def.rarity)} intensity={1} variant="full" />
              )}
            </div>
            <p className="bv-inspect-desc">{def.desc}</p>
            <div className="bv-inspect-syns">
              {(def.tags ?? []).map((t) => (
                <SynergyEmblem key={t} id={t} />
              ))}
            </div>
            <button type="button" className="bv-inspect-close" onClick={onClose}>
              收起卡面
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const SEAT_AVATARS = [
  '/assets/battle/characters/rongrong.webp',
  '/assets/battle/characters/xiaofang.webp',
  '/assets/battle/characters/xiangxiang.webp',
  '/assets/battle/characters/qiqi.webp',
  '/assets/battle/characters/yuwan.webp',
  '/assets/battle/characters/fufu.webp',
];

/** 8 人角色头像环 + 血条条纹战况带（极高可视化密度） */
export function VisualSeatStrip({
  seats,
  myIndex,
  showReady,
}: {
  seats: TftSeat[];
  myIndex: number;
  showReady?: boolean;
}) {
  const ordered = [...seats].sort((a, b) => {
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    if (!a.eliminated) return b.hp - a.hp;
    return a.rank - b.rank;
  });

  return (
    <div className="bv-seat-strip" aria-label="全场8位棋手战况">
      {ordered.map((s) => {
        const isMe = s.index === myIndex;
        const hpPct = Math.max(0, Math.min(100, s.hp));
        const avatar = SEAT_AVATARS[s.index % SEAT_AVATARS.length];
        return (
          <div
            key={s.index}
            className={`bv-seat-avatar-pill ${isMe ? 'me' : ''} ${s.eliminated ? 'dead' : ''}`}
            title={`${s.name}${s.isBot ? ' (AI)' : ''} · ${s.eliminated ? `第${s.rank}名淘汰` : `${s.hp} HP`}`}
          >
            <div className="bv-seat-ring">
              <img src={avatar} alt={s.name} draggable={false} />
              {s.eliminated && <span className="bv-seat-rank-tag">#{s.rank}</span>}
              {!s.eliminated && s.streak >= 2 && <span className="bv-seat-flame">🔥</span>}
              {!s.eliminated && showReady && s.ready && <span className="bv-seat-ready-dot">✓</span>}
            </div>
            <div className="bv-seat-meta">
              <span className="bv-seat-name">{isMe ? '我' : s.name}</span>
              <div className="bv-seat-hpbar">
                <i style={{ width: `${hpPct}%` }} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** 5 颗利息金币珠可视化 */
export function InterestCoins({ gold }: { gold: number }) {
  const pips = Math.min(5, Math.floor(gold / 10));
  return (
    <span className="bv-interest-coins" title={`当前利息：每回合额外 +${pips} 金（每满10金+1，上限5）`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} className={i < pips ? 'lit' : ''} />
      ))}
    </span>
  );
}

/** 4 技能精绘 SVG 符文图标 */
export function SkillGlyph({ skill }: { skill: 'break' | 'swap' | 'wager' | 'sabotage' }) {
  if (skill === 'break') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4" />
      </svg>
    );
  }
  if (skill === 'swap') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
      </svg>
    );
  }
  if (skill === 'wager') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M4 14a4 4 0 0 1 3.5-3.97A5.5 5.5 0 0 1 18.2 9a3.5 3.5 0 0 1 1.8 6.5H5.5A3.5 3.5 0 0 1 4 14z" />
    </svg>
  );
}
