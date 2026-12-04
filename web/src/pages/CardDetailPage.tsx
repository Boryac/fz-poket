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
  const owned = useGameStore((s) => s.cards.some((item) => item.cardDefId === cardId));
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
              {owned ? '已拥有' : '未拥有'}
            </span>
          </div>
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
