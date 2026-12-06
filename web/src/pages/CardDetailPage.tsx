import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { RarityBadge } from '@/components/ui/RarityBadge';
import { FoilOverlay } from '@/components/ui/FoilOverlay';
import { RARITY_FX, foilFinish, hasFoil } from '@/components/ui/rarityFx';
import { useCardTilt } from '@/hooks/useCardTilt';
import { getCard } from '@/data/cards';
import { VOLUME_MAP } from '@/data/volumes';
import { POI_MAP } from '@/data/pois';
import { useGameStore } from '@/store/useGameStore';

export default function CardDetailPage() {
  const { cardId } = useParams();
  const card = cardId ? getCard(cardId) : undefined;
  // 选择器必须返回稳定引用：zustand v5 以它作 getSnapshot，每次新建数组会触发无限重渲染（React #185）。
  const cards = useGameStore((s) => s.cards);
  const ownedCards = useMemo(() => cards.filter((item) => item.cardDefId === cardId), [cards, cardId]);
  const owned = ownedCards.length > 0;
  const ownedCount = ownedCards.reduce((sum, item) => sum + (item.count ?? 1), 0);
  const decompose = useGameStore((s) => s.decompose);
  const storeError = useGameStore((s) => s.error);
  const [decomposing, setDecomposing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { tilt, onPointerMove, onPointerLeave } = useCardTilt();

  if (!card) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-500)' }}>
        卡牌不存在
      </div>
    );
  }

  const volume = VOLUME_MAP[card.volumeId];
  const poi = POI_MAP[card.poiId];
  const isFoil = hasFoil(card.rarity);
  const dustPerDuplicate = card.rarity === 'N' ? 2 : card.rarity === 'R' ? 6 : card.rarity === 'SR' ? 20 : card.rarity === 'SSR' ? 60 : 120;

  const handleDecompose = async (count: number) => {
    if (decomposing || ownedCount <= 1) return;
    setDecomposing(true);
    const result = await decompose(card.id, count);
    setDecomposing(false);
    if (result) {
      setNotice(`已分解 ${result.decomposed} 张重复卡，+${result.dust_earned} 尘`);
      window.setTimeout(() => setNotice(null), 2600);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <header className="mx-auto flex w-full max-w-[1000px] items-center gap-3 border-b border-[var(--line-200)] px-5 py-4 lg:px-10 lg:py-5">
        <Link to="/play/collection" className="rounded-full border border-[var(--line-200)] px-2 py-1 text-[13px]">←</Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>卡牌详情</div>
          <h1 className="font-display text-[18px] font-black">{card.name}</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1000px] flex-1 px-5 pb-32 pt-4 lg:px-10 lg:pb-12 lg:pt-8">
        <div className="lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-10 xl:gap-12">
        <div
          className="relative mx-auto aspect-[501/695] w-[min(82vw,320px)] overflow-hidden rounded-[20px] border bg-[var(--surface-100)] shadow-[0_24px_44px_rgba(20,60,140,0.28)] lg:sticky lg:top-24 lg:w-full lg:max-w-[360px] lg:mx-0"
          style={{
            borderColor: RARITY_FX[card.rarity].accent,
            transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            transformStyle: 'preserve-3d',
          }}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
        >
          <img src={card.artUrl} alt={card.name} className="h-full w-full object-cover" draggable={false} />
          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/75 to-transparent px-3 pb-3 pt-10">
            <div>
              <div className="font-display text-[20px] font-black text-white">{card.name}</div>
              <div className="mt-0.5 text-[10px] text-white/75">{card.desc}</div>
            </div>
            <RarityBadge rarity={card.rarity} />
          </div>
          {isFoil && <FoilOverlay finish={foilFinish(card.rarity)} intensity={0.9} specular shimmer tilt />}
        </div>

        <div className="min-w-0">
        <div className="mt-4 space-y-2 rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-4 text-[12px] lg:mt-0 lg:p-5">
          <div className="flex justify-between">
            <span style={{ color: 'var(--ink-500)' }}>所属</span>
            <span className="font-bold">{volume?.name ?? card.volumeId}</span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: 'var(--ink-500)' }}>点位</span>
            <span className="font-bold">{poi?.name ?? card.poiId}</span>
          </div>
          <div className="flex justify-between">
            <span style={{ color: 'var(--ink-500)' }}>状态</span>
            <span className="font-bold" style={{ color: owned ? 'var(--teal)' : 'var(--ink-300)' }}>
              {owned ? `已拥有 ×${ownedCount}` : '未拥有'}
            </span>
          </div>
          {owned && ownedCount > 1 && (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line-200)] pt-2">
              <span className="text-[11px]" style={{ color: 'var(--gold)' }}>
                重复 {ownedCount - 1} 张 · 每张 +{dustPerDuplicate} 尘
              </span>
              <span className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  disabled={decomposing}
                  onClick={() => void handleDecompose(1)}
                  className="rounded-full border px-2.5 py-1 text-[10px] font-bold disabled:opacity-40"
                  style={{ borderColor: 'var(--gold)', color: 'var(--gold)' }}
                >
                  {decomposing ? '分解中…' : '分解 1 张'}
                </button>
                {ownedCount > 2 && (
                  <button
                    type="button"
                    disabled={decomposing}
                    onClick={() => void handleDecompose(ownedCount - 1)}
                    className="rounded-full bg-[var(--ink-900)] px-2.5 py-1 text-[10px] font-bold text-white disabled:opacity-40"
                  >
                    全部 {ownedCount - 1} 张
                  </button>
                )}
              </span>
            </div>
          )}
          {(notice || storeError) && (
            <div className="text-[11px]" style={{ color: storeError ? 'var(--danger)' : 'var(--teal)' }}>
              {storeError ?? notice}
            </div>
          )}
        </div>

        <section className="mt-4 rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-5">
          <div className="text-[10px] font-bold tracking-[2.5px]" style={{ color: 'var(--gold)' }}>卡面故事</div>
          <h2 className="font-display mt-1 text-[20px] font-black">{card.name}背后的福州</h2>
          <p className="mt-3 text-[13px] leading-[1.9]" style={{ color: 'var(--ink-700)' }}>
            {card.story ?? card.desc}
          </p>
          <p className="mt-3 border-t border-[var(--line-200)] pt-3 text-[11px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>
            {card.desc}
          </p>
        </section>

        {card.culture && (
          <section className="mt-4 rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-5">
            <div className="text-[10px] font-bold tracking-[2.5px]" style={{ color: 'var(--gold)' }}>文化介绍</div>
            <p className="mt-3 text-[13px] leading-[1.9]" style={{ color: 'var(--ink-700)' }}>
              {card.culture}
            </p>
          </section>
        )}

        {card.knowledge && card.knowledge.length > 0 && (
          <section className="mt-4 rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-5">
            <div className="text-[10px] font-bold tracking-[2.5px]" style={{ color: 'var(--gold)' }}>知识点</div>
            <ul className="mt-3 space-y-2">
              {card.knowledge.map((item) => (
                <li key={item} className="flex gap-2 text-[13px] leading-[1.9]" style={{ color: 'var(--ink-700)' }}>
                  <span aria-hidden>·</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        </div>
        </div>
      </main>

      <footer className="border-t border-[var(--line-200)] px-5 py-4 lg:px-10">
        <Link to="/play/exchange" className="mx-auto block w-full max-w-[760px] rounded-full bg-[var(--ink-900)] py-3 text-center text-[15px] font-bold text-white transition-colors hover:bg-[var(--ink-700)]">
          前往兑换
        </Link>
      </footer>
    </div>
  );
}
