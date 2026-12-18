import { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { FoilOverlay } from '@/components/ui/FoilOverlay';
import { RARITY_FX, RARITY_ORDER, foilFinish, hasFoil } from '@/components/ui/rarityFx';
import { IconArrowLeft } from '@/components/ui/Icons';
import { cardThumbUrl, getCard } from '@/data/cards';
import { useGameStore } from '@/store/useGameStore';
import { settlePack, type SettleResult } from '@/api/endpoints';
import type { Rarity } from '@/types';

export default function ResultPage() {
  const navigate = useNavigate();
  const { packId } = useParams();
  const pack = useGameStore((s) => s.packs.find((item) => item.id === packId));
  const receipt = useGameStore((s) => s.lastSettle);
  const mode = useGameStore((s) => s.mode);
  const packs = useGameStore((s) => s.packs);
  const [history, setHistory] = useState<(SettleResult & { packId: string }) | null>(null);
  const lastSettle = receipt?.packId === packId ? receipt : history?.packId === packId ? history : null;
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!packId || pack?.status !== 'opened' || lastSettle || mode === 'demo') return;
    let active = true;
    // 刷新或访问历史结算页时，读回摘要并兼容旧版已开未结算的卡包。
    settlePack(packId, {}).then(result => {
      if (!active) return;
      setHistory({ ...result, packId });
      void useGameStore.getState().reloadCollection();
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [packId, pack?.status, lastSettle, mode, retry]);
  const decompose = useGameStore((s) => s.decompose);
  const storeError = useGameStore((s) => s.error);
  const [decomposing, setDecomposing] = useState<string | null>(null);
  const [decomposed, setDecomposed] = useState<Set<string>>(() => new Set());
  const settled = mode === 'demo' || !!lastSettle?.settled;
  const [toast, setToast] = useState<string | null>(null);
  const dustReward = (rarity: Rarity) =>
    rarity === 'N' ? 2 : rarity === 'R' ? 6 : rarity === 'SR' ? 20 : rarity === 'SSR' ? 60 : 120;

  if (!pack) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-500)' }}>
        结算记录不存在
      </div>
    );
  }

  if (pack.status !== 'opened') return <Link to={'/play/open/' + pack.id}>前往开包</Link>;
  const unopened = packs.filter(item => item.status === 'unopened');
  const next = unopened.find(item => item.packType === pack.packType) ?? unopened[0];
  const packCardIds = pack.cardIds ?? [];
  const packCards = packCardIds
    .map((cardDefId, copy) => ({ cardDefId, copy }))
    .sort((a, b) => {
      const ra = getCard(a.cardDefId)?.rarity ?? 'N';
      const rb = getCard(b.cardDefId)?.rarity ?? 'N';
      return (RARITY_ORDER[ra] ?? 0) - (RARITY_ORDER[rb] ?? 0);
    });

  // 结算后：新增/重复以 settle 响应为权威（is_new 为玩家全历史首次拥有该卡面）。
  const newCardIds = new Set(lastSettle?.new_cards.map((c) => c.card_def_id) ?? []);
  const duplicateCardIds = new Set(lastSettle?.duplicates.map((c) => c.card_def_id) ?? []);
  const duplicatesLeft = Math.max(0, (lastSettle?.duplicates.length ?? 0) - decomposed.size);

  // 本次开包稀有度统计条：N/R/SR/SSR/UR 各几张，最高稀有度高亮。
  const rarityCount = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 } as Record<string, number>;
  let topRarity: Rarity = 'N';
  for (const card of packCards) {
    const rarity = getCard(card.cardDefId)?.rarity ?? 'N';
    rarityCount[rarity] += 1;
    if ((RARITY_ORDER[rarity] ?? 0) > (RARITY_ORDER[topRarity] ?? 0)) topRarity = rarity;
  }

  const isDuplicate = (card: { cardDefId: string; copy: number }) =>
    duplicateCardIds.has(card.cardDefId) && !decomposed.has(String(card.copy)) &&
    (!newCardIds.has(card.cardDefId) || packCardIds.indexOf(card.cardDefId) !== card.copy);

  const duplicateDust = (cardDefId: string, rarity: Rarity) => {
    const entry = lastSettle?.duplicates.find((item) => item.card_def_id === cardDefId);
    return entry?.dust ?? dustReward(rarity);
  };

  const handleDecompose = async (cardDefId: string, copy: number) => {
    setDecomposing(cardDefId);
    const result = await decompose(cardDefId, 1);
    setDecomposing(null);
    if (result) {
      setDecomposed((prev) => new Set(prev).add(String(copy)));
      setToast(`已分解 ${result.decomposed} 张重复卡，+${result.dust_earned} 尘`);
      window.setTimeout(() => setToast(null), 2600);
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-[1100px] flex-col overflow-y-auto">
      <header className="flex items-center gap-3 border-b border-[var(--line-200)] px-5 py-4 lg:px-10 lg:py-5">
        <Link
          to="/play/packs"
          aria-label="返回"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line-200)]"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconArrowLeft size={18} />
        </Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>开包结算</div>
          <h1 className="text-[17px] font-black">
            获得 {packCards.length} 张卡
            {settled && (
              <span className="ml-2 text-[12px] font-bold" style={{ color: 'var(--teal)' }}>
                · 新增 {(lastSettle?.new_cards.length ?? 0)} / 重复 {(lastSettle?.duplicates.length ?? 0)}
              </span>
            )}
          </h1>
        </div>
      </header>

      <main className="flex-1 px-5 pb-8 pt-4 lg:px-10 lg:pt-6">
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] px-4 py-3">
          <span className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--ink-300)' }}>本次稀有度</span>
          {(['N', 'R', 'SR', 'SSR', 'UR'] as const).map((rarity) => {
            const count = rarityCount[rarity] ?? 0;
            const isTop = rarity === topRarity && count > 0;
            const fx = RARITY_FX[rarity];
            return (
              <span
                key={rarity}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-black"
                style={{
                  background: isTop ? fx.accent : 'var(--surface-100)',
                  color: isTop ? '#fff' : 'var(--ink-500)',
                }}
              >
                {rarity} ×{count}
              </span>
            );
          })}
        </div>

        <ul className="grid gap-3 lg:grid-cols-2">
          {packCards.map((card, index) => {
            const def = getCard(card.cardDefId);
            if (!def) return null;
            const isFoil = hasFoil(def.rarity);
            const isNewCard = newCardIds.has(card.cardDefId) && packCardIds.indexOf(card.cardDefId) === card.copy;
            return (
              <motion.li
                key={card.cardDefId + '-' + index}
                className="flex items-center gap-3 rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-3"
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.08 }}
              >
                <div
                  className="relative aspect-[3/4] w-[72px] shrink-0 overflow-hidden rounded-[var(--radius-12)] border bg-[var(--surface-100)]"
                  style={{ borderColor: def.rarity === topRarity ? RARITY_FX[def.rarity].accent : undefined }}
                >
                  <img
                    src={cardThumbUrl(def)}
                    srcSet={`${cardThumbUrl(def)} 360w, ${def.artUrl} 720w`}
                    sizes="72px"
                    alt={def.name}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                  {isFoil && <FoilOverlay finish={foilFinish(def.rarity)} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-bold">{def.name}</span>
                    <RarityBadge rarity={def.rarity} />
                    {settled && isNewCard && (
                      <span className="rounded-full bg-[var(--gold)] px-1.5 py-0.5 text-[9px] font-black text-[var(--ink-900)]">NEW</span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-[11px]" style={{ color: 'var(--ink-500)' }}>
                      {settled && isDuplicate(card) ? '重复卡 · 可手动分解' : decomposed.has(String(card.copy)) ? '已分解' : settled ? '已入库' : '正在读取结算记录'}
                    </span>
                    {settled && isDuplicate(card) && (
                      <button
                        type="button"
                        disabled={decomposing === card.cardDefId}
                        onClick={() => handleDecompose(card.cardDefId, card.copy)}
                        className="rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors"
                        style={{
                          borderColor: 'var(--gold)',
                          color: 'var(--gold)',
                          opacity: decomposing === card.cardDefId ? 0.5 : 1,
                        }}
                      >
                        {decomposing === card.cardDefId ? '分解中…' : `分解 +${duplicateDust(card.cardDefId, def.rarity)}尘`}
                      </button>
                    )}
                  </div>
                </div>
              </motion.li>
            );
          })}
        </ul>

        {settled && duplicatesLeft > 0 && (
          <div className="mt-4 rounded-[var(--radius-16)] border border-[var(--gold)] bg-[var(--surface-0)] p-4">
            <div className="text-[12px] font-bold" style={{ color: 'var(--gold)' }}>
              {duplicatesLeft} 张重复卡待分解
            </div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-500)' }}>
              重复卡不会自动发尘；点击卡片右侧「分解」按钮手动分解得尘
            </div>
          </div>
        )}
      {(toast || storeError) && (
          <div
            className="mt-4 rounded-[var(--radius-12)] border p-3 text-[12px]"
            style={{
              borderColor: storeError ? 'var(--danger)' : 'var(--teal)',
              color: storeError ? 'var(--danger)' : 'var(--teal)',
            }}
          >
            {storeError ?? toast}
          </div>
        )}
      </main>

      <footer className="border-t border-[var(--line-200)] px-5 py-4 lg:px-10">
        {failed && <button className="mb-2 text-sm" onClick={() => { setFailed(false); setRetry(n => n + 1); }}>结算记录加载失败，点击重试</button>}
        <div className="flex gap-3">
          <button type="button" onClick={() => navigate('/play/packs', { replace: true })} className="flex min-h-12 flex-1 items-center justify-center rounded-full border border-[var(--line-200)] text-sm font-bold">
            确认入库
          </button>
          <Link to={next ? '/play/open/' + next.id : '/play/packs'} replace className="flex min-h-12 flex-1 items-center justify-center rounded-full bg-[var(--ink-900)] text-[15px] font-bold text-white">
            继续抽卡
          </Link>
        </div>
        {!next && <p className="mt-2 text-center text-xs text-[var(--ink-500)]">暂无未开卡包，继续抽卡将返回卡包页</p>}
        <Link to="/play/collection" className="mt-2 block text-center text-[12px] font-semibold" style={{ color: 'var(--teal)' }}>
          查看图鉴 →
        </Link>
      </footer>
    </div>
  );
}
