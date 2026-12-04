import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getCard } from '@/data/cards';
import { getPoi } from '@/data/pois';
import { formatPosterDate, generatePoster } from '@/game/share';
import type { CardDef, Poi } from '@/types';

interface ShareRouteState {
  card: CardDef;
  poi: Poi;
  date: string;
}

export default function SharePage() {
  const { id } = useParams();
  const [state, setState] = useState<ShareRouteState | null>(null);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!id) return;
    // 路由参数格式：cardId::poiId::date（cardId/poiId 自身含连字符，故用 :: 分隔）。
    const [cardId, poiId, datePart] = id.split('::');
    const card = getCard(cardId ?? '');
    const poi = poiId ? getPoi(poiId) : undefined;
    const date = datePart || new Date().toISOString().slice(0, 10);
    if (!card || !poi) {
      setFailed(true);
      return;
    }
    setState({ card, poi, date });
    let cancelled = false;
    void generatePoster(card, poi, formatPosterDate(date))
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (failed || !state) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
        <div className="text-[15px] font-bold">分享链接无效</div>
        <div className="text-[12px]" style={{ color: 'var(--ink-500)' }}>
          请从开包结算页生成分享图。
        </div>
        <Link to="/play/map" className="text-[13px] font-semibold" style={{ color: 'var(--teal)' }}>
          返回地图 →
        </Link>
      </div>
    );
  }

  const { card, poi, date } = state;

  return (
    <div className="mx-auto flex h-full w-full max-w-[1100px] flex-col overflow-y-auto">
      <header className="flex items-center gap-3 border-b border-[var(--line-200)] px-5 py-4 lg:px-10 lg:py-5">
        <Link to="/play/packs" className="rounded-full border border-[var(--line-200)] px-2 py-1 text-[13px]">←</Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>分享预览</div>
          <h1 className="text-[17px] font-black">{card.name}</h1>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-6 px-5 pb-10 pt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8 lg:px-10 lg:pb-12 lg:pt-10">
        {dataUrl ? (
          <img src={dataUrl} alt={`${card.name} 分享海报`} className="w-full rounded-[var(--radius-16)] border border-[var(--line-200)] lg:max-h-[calc(100dvh-220px)] lg:object-contain" />
        ) : (
          <div className="flex w-full items-center justify-center rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-50)] py-24 text-[13px]" style={{ color: 'var(--ink-500)' }}>
            海报生成中…
          </div>
        )}

        <div className="w-full space-y-4 lg:sticky lg:top-24">
          <div className="w-full rounded-[var(--radius-16)] border border-dashed border-[var(--line-200)] bg-[var(--surface-50)] p-4">
            <div className="text-center text-[11px] lg:text-left" style={{ color: 'var(--ink-500)' }}>
              把这张海报分享给朋友，一起到福州走走吧。
            </div>
          </div>

          <div className="text-center text-[11px] lg:text-left" style={{ color: 'var(--ink-500)' }}>
            {poi.name} · {formatPosterDate(date)}
          </div>
        </div>
      </main>

      <footer className="border-t border-[var(--line-200)] px-5 py-4 lg:px-10">
        <Link to="/play/map" className="block rounded-full bg-[var(--ink-900)] py-3 text-center text-[15px] font-bold text-white">
          返回地图
        </Link>
      </footer>
    </div>
  );
}
