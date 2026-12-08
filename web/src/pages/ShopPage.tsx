import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { playQuietCue } from '@/audio/quiet';
import { fetchShop, purchaseShopItem } from '@/api/endpoints';
import { useGameStore } from '@/store/useGameStore';
import { useStoryStore } from '@/store/useStoryStore';
import { IconArrowLeft, IconDiamond, IconStar } from '@/components/ui/Icons';
import type { ShopItem, ShopState } from '@/types';

function ItemIcon({ item }: { item: ShopItem }) {
  if (item.effect.type === 'battleCharacter' && item.effect.characterId) {
    return (
      <img
        src={`/assets/battle/characters/${item.effect.characterId}.webp`}
        alt={item.name}
        className="h-12 w-12 rounded-[16px] object-cover object-top border border-[var(--line-200)] lg:h-16 lg:w-16 lg:rounded-[20px]"
        draggable={false}
      />
    );
  }
  return (
    <span className="flex h-12 w-12 items-center justify-center rounded-[16px] bg-[var(--surface-50)] text-[var(--gold)] lg:h-16 lg:w-16 lg:rounded-[20px]">
      {item.icon === 'treasure' ? <IconDiamond size={23} /> : <IconStar size={23} />}
    </span>
  );
}

export default function ShopPage() {
  const reloadData = useGameStore((s) => s.reloadData);
  const ready = useGameStore((s) => s.ready);
  const [shop, setShop] = useState<ShopState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoading(true);
    fetchShop()
      .then((value) => {
        if (!cancelled) setShop(value);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '商店暂时无法加载');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ready]);

  const items = useMemo(() => shop?.items ?? [], [shop]);
  const supplyItems = useMemo(() => items.filter((i) => i.effect.type !== 'battleCharacter'), [items]);
  const partnerItems = useMemo(() => items.filter((i) => i.effect.type === 'battleCharacter'), [items]);

  const buy = async (item: ShopItem) => {
    if (!shop || busyId || shop.dust < item.price) return;
    if (item.oneTime && (shop.inventory[item.id] ?? 0) > 0) return;
    setBusyId(item.id);
    setError(null);
    setMessage(null);
    try {
      const result = await purchaseShopItem(item.id);
      setShop((current) => (current ? { ...current, inventory: result.inventory, dust: result.dust } : current));
      setMessage(
        item.effect.type === 'battleCharacter'
          ? `已永久解锁对战伙伴「${item.name.split(' · ')[0]}」，可前往对战使用`
          : `「${item.name}」已放入背包，下一包生成时自动生效`,
      );
      void playQuietCue('sparkle', 0.28);
      await reloadData();
      // 购买成功：通知剧情系统（服务端核验 shop_purchase_any）。
      void useStoryStore.getState().completeCurrentStep();
      const flash = flashRef.current;
      if (flash) {
        flash.animate(
          [
            { opacity: 0, transform: 'translateY(6px) scale(0.96)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
            { opacity: 0 },
          ],
          { duration: 1200, easing: 'ease-out' },
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '购买失败，请稍后再试');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-[1200px] flex-col overflow-y-auto bg-[var(--surface-50)] lg:bg-transparent">
      <header className="flex items-center gap-3 border-b border-[var(--line-200)] bg-[var(--surface-0)] px-5 py-4 lg:px-10 lg:py-5">
        <Link to="/play/map" aria-label="返回地图" className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line-200)]">
          <IconArrowLeft size={19} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--ink-500)' }}>FZ POKET!</div>
          <h1 className="font-display text-[22px] font-black">商店</h1>
        </div>
        <span className="flex items-center gap-1.5 rounded-full bg-[rgba(201,162,39,0.12)] px-3 py-2 text-[12px] font-black">
          <IconDiamond size={13} className="text-[var(--gold)]" />
          {shop?.dust ?? 0}
        </span>
      </header>

      <main className="flex-1 px-5 pb-10 pt-4 lg:px-10 lg:pb-16 lg:pt-6">
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start lg:gap-8">
          <div>
            <div className="relative overflow-hidden rounded-[22px] border border-[rgba(201,162,39,0.35)] bg-[var(--surface-0)] p-5 lg:flex lg:items-center lg:justify-between lg:p-6">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_120%_at_100%_0%,rgba(201,162,39,0.14),transparent_60%)]" />
              <div className="relative">
                <div className="text-[12px] font-black lg:text-[20px]">坊巷尘 · 出行补给</div>
                <p className="mt-1 text-[11px] leading-relaxed lg:mt-2 lg:max-w-[520px] lg:text-[12px]" style={{ color: 'var(--ink-500)' }}>
                  购买后放入背包，下一次在景点围栏内获得卡包时自动生效。
                </p>
              </div>
              <span className="relative mt-3 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface-50)] px-3 py-1.5 text-[10px] font-bold lg:mt-0" style={{ color: 'var(--ink-500)' }}>
                <IconDiamond size={11} className="text-[var(--gold)]" /> 库存补给
              </span>
            </div>

            {error && (
              <div className="mt-3 rounded-[14px] border border-[rgba(176,58,46,0.25)] bg-[rgba(176,58,46,0.06)] px-3 py-2 text-[11px] text-[var(--danger)]">
                {error}
              </div>
            )}
            {message && (
              <div ref={flashRef} className="mt-3 rounded-[14px] border border-[rgba(14,124,116,0.22)] bg-[rgba(14,124,116,0.07)] px-3 py-2 text-[11px] text-[var(--teal)]">
                {message}
              </div>
            )}

            {loading ? (
              <div className="mt-8 text-center text-[12px]" style={{ color: 'var(--ink-500)' }}>正在准备补给…</div>
            ) : (
              <div className="mt-4 space-y-6">
                <div>
                  <h2 className="mb-3 text-[13px] font-black" style={{ color: 'var(--ink-700)' }}>出行补给</h2>
                  <div className="grid gap-3 sm:grid-cols-2 lg:gap-4">
                    {supplyItems.map((item, index) => {
                      const owned = shop?.inventory[item.id] ?? 0;
                      const canBuy = (shop?.dust ?? 0) >= item.price && !busyId;
                      return (
                        <motion.article
                          key={item.id}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: index * 0.06, type: 'spring', stiffness: 280, damping: 26 }}
                          whileTap={{ scale: 0.985 }}
                          className="rounded-[20px] border border-[var(--line-200)] bg-[var(--surface-0)] p-4 transition-[transform,border-color,box-shadow] hover:-translate-y-0.5 hover:border-[var(--ink-300)] hover:shadow-[0_12px_28px_rgba(20,30,50,0.08)] lg:p-5"
                        >
                          <div className="flex items-start gap-3 lg:gap-4">
                            <ItemIcon item={item} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="text-[15px] font-black lg:text-[18px]">{item.name}</h3>
                                {owned > 0 && (
                                  <span className="rounded-full bg-[var(--surface-100)] px-2 py-0.5 text-[9px] font-bold" style={{ color: 'var(--ink-500)' }}>
                                    持有 {owned}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-[11px] leading-relaxed lg:mt-2 lg:text-[12px]" style={{ color: 'var(--ink-500)' }}>{item.description}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!canBuy}
                            onClick={() => void buy(item)}
                            className="mt-4 flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-[12px] font-bold text-white transition-[background-color,opacity] hover:bg-[var(--ink-700)] disabled:opacity-40 disabled:hover:bg-[var(--ink-900)] lg:mt-5 lg:h-11"
                            style={{ background: 'var(--ink-900)' }}
                          >
                            <IconDiamond size={12} />
                            {busyId === item.id ? '购买中…' : `${item.price} 尘兑换`}
                          </button>
                        </motion.article>
                      );
                    })}
                  </div>
                </div>

                {partnerItems.length > 0 && (
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-[13px] font-black" style={{ color: 'var(--ink-700)' }}>对战伙伴（永久解锁）</h2>
                      <Link to="/play/battle" className="text-[11px] font-bold" style={{ color: 'var(--teal)' }}>去对战 →</Link>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:gap-4">
                      {partnerItems.map((item, index) => {
                        const owned = (shop?.inventory[item.id] ?? 0) > 0;
                        const canBuy = !owned && (shop?.dust ?? 0) >= item.price && !busyId;
                        return (
                          <motion.article
                            key={item.id}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: index * 0.05, type: 'spring', stiffness: 280, damping: 26 }}
                            className="rounded-[20px] border border-[var(--line-200)] bg-[var(--surface-0)] p-4 lg:p-5"
                          >
                            <div className="flex items-start gap-3 lg:gap-4">
                              <ItemIcon item={item} />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <h3 className="text-[15px] font-black">{item.name}</h3>
                                  {owned && (
                                    <span className="rounded-full bg-[rgba(14,124,116,0.12)] px-2 py-0.5 text-[10px] font-bold" style={{ color: 'var(--teal)' }}>
                                      已解锁
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>{item.description}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!canBuy}
                              onClick={() => void buy(item)}
                              className="mt-4 flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-[12px] font-bold text-white transition-[background-color,opacity] disabled:opacity-40"
                              style={{ background: owned ? 'var(--ink-500)' : 'var(--ink-900)' }}
                            >
                              <IconDiamond size={12} />
                              {owned ? '已拥有该伙伴' : busyId === item.id ? '兑换中…' : `${item.price} 尘兑换`}
                            </button>
                          </motion.article>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <p className="mt-6 text-center text-[10px] lg:hidden" style={{ color: 'var(--ink-300)' }}>
              补给只在下一包生成时消耗
            </p>
          </div>

          <aside className="mt-5 hidden rounded-[22px] border border-[var(--line-200)] bg-[var(--surface-0)] p-5 lg:sticky lg:top-24 lg:mt-0 lg:block">
            <div className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--ink-300)' }}>补给规则</div>
            <div className="mt-4 space-y-4">
              <div>
                <div className="text-[12px] font-black">生效时机</div>
                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>下一包生成时生效。</p>
              </div>
              <div>
                <div className="text-[12px] font-black">作用范围</div>
                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--ink-500)' }}>仅未生成的卡包。</p>
              </div>
            </div>
            <div className="mt-5 border-t border-[var(--line-200)] pt-4">
              <div className="text-[10px] font-bold tracking-[1.5px]" style={{ color: 'var(--ink-300)' }}>当前持有</div>
              <div className="mt-3 space-y-2.5">
                {items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-[12px]">
                    <span style={{ color: 'var(--ink-500)' }}>{item.name}</span>
                    <span className="font-black">× {shop?.inventory[item.id] ?? 0}</span>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
