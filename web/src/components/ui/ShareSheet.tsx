import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RarityBadge } from '@/components/ui/RarityBadge';
import type { CardDef, Poi } from '@/types';
import { copyShareText, downloadPoster, formatPosterDate, generatePoster } from '@/game/share';

export interface ShareSheetProps {
  card: CardDef;
  poi: Poi;
  /** ISO 日期字符串（obtainedAt 等）；内部格式化为中文长日期。 */
  date: string;
  onClose: () => void;
}

export function ShareSheet({ card, poi, date, onClose }: ShareSheetProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    void generatePoster(card, poi, formatPosterDate(date))
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
          setBusy(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMessage('海报生成失败，请重试');
          setBusy(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [card, poi, date]);

  const handleSave = useCallback(() => {
    if (!dataUrl) return;
    downloadPoster(dataUrl);
  }, [dataUrl]);

  const handleSystemShare = useCallback(async () => {
    if (!dataUrl) return;
    const shareData: ShareData = { title: 'FZ Poket!', text: `我在「${poi.name}」开出了「${card.name}」`, url: location.href };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        // 其余错误降级为复制链接。
      }
    }
    const ok = await copyShareText(card, poi, formatPosterDate(date));
    setMessage(ok ? '链接已复制' : '系统分享不可用，请长按预览图保存');
  }, [card, dataUrl, date, poi]);

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-50 flex items-end justify-center"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        role="dialog"
        aria-modal="true"
        aria-label="分享海报"
      >
        <div
          className="absolute inset-0 bg-black/50"
          onClick={onClose}
          aria-hidden
        />
        <motion.div
          className="relative w-full max-w-[430px] rounded-t-[var(--radius-24)] bg-[var(--surface-0)] p-4 pb-6"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 320, damping: 32 }}
        >
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--line-200)]" aria-hidden />
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-black">{card.name}</span>
              <RarityBadge rarity={card.rarity} />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[var(--line-200)] px-2.5 py-1 text-[13px]"
              style={{ color: 'var(--ink-500)' }}
            >
              关闭
            </button>
          </div>

          <div className="flex items-center justify-center rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-50)] p-3">
            {busy ? (
              <div className="py-16 text-[13px]" style={{ color: 'var(--ink-500)' }}>
                海报生成中…
              </div>
            ) : dataUrl ? (
              <img src={dataUrl} alt={`${card.name} 分享海报`} className="max-h-[52vh] w-auto rounded-[var(--radius-12)]" />
            ) : (
              <div className="py-16 text-[13px]" style={{ color: 'var(--danger)' }}>
                {message ?? '海报生成失败'}
              </div>
            )}
          </div>

          <div className="mt-3 text-center text-[11px]" style={{ color: 'var(--ink-500)' }}>
            {poi.name} · {formatPosterDate(date)}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={!dataUrl || busy}
              className="rounded-full bg-[var(--ink-900)] py-3 text-[15px] font-bold text-white disabled:opacity-40"
            >
              保存图片
            </button>
            <button
              type="button"
              onClick={() => void handleSystemShare()}
              disabled={!dataUrl || busy}
              className="rounded-full border border-[var(--teal)] py-3 text-[15px] font-bold disabled:opacity-40"
              style={{ color: 'var(--teal)' }}
            >
              系统分享
            </button>
          </div>
          {message && <div className="mt-2 text-center text-[11px]" style={{ color: 'var(--teal)' }}>{message}</div>}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
