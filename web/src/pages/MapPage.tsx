import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import { POIS } from '@/data/pois';
import { useGameStore } from '@/store/useGameStore';
import { useStoryStore } from '@/store/useStoryStore';
import { MapCanvas } from '@/components/map/MapCanvas';
import { MapSheet, sheetHeightFor, type SheetSnap } from '@/components/map/MapSheet';
import { FenceAmbience } from '@/components/map/FenceAmbience';
import { PackRewardFX } from '@/components/map/PackRewardFX';
import { PlaceCard } from '@/components/map/PlaceCard';
import { RoutePicker, type RouteCandidate } from '@/components/map/RoutePicker';
import { StoryMapBanner, StoryMapButton } from '@/components/story/StoryMapEntry';
import { useStoryUnlocks } from '@/components/story/useStoryUnlocks';
import { IconLocate, IconChevronUp } from '@/components/ui/Icons';
import { useGeolocation, type GeoPoint } from '@/hooks/useGeolocation';
import { useMediaQuery, useViewportHeight } from '@/hooks/useMediaQuery';
import { prefetchGsap } from '@/vendor/gsapLazy';
import { formatDistance, poiToTile, gcj02ToWgs84, haversineM, walkMinutes, wgs84ToGcj02, wgsToTile, type LatLng } from '@/lib/geo';
import { amapNavigationUrl } from '@/lib/amap';
import type { Poi } from '@/types';

interface FocusState {
  point: LatLng;
  zoom: number;
  paddingBottom: number;
  nonce: number;
}

interface DwellState {
  checkinId: string;
  poiId: string;
  poiName: string;
  packType: Poi['packType'];
  requiredSec: number;
  startedAt: number;
  remaining: number;
  finishing?: boolean;
}

function formatRemaining(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  if (safe < 60) return `${safe}s`;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatDuration(sec: number): string {
  const safe = Math.max(1, Math.floor(sec));
  if (safe < 60) return `${safe} 秒`;
  return `${Math.round(safe / 60)} 分钟`;
}

function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-40 flex justify-center px-6 lg:bottom-6">
      <div className="rounded-full bg-[var(--ink-900)] px-4 py-2 text-[12px] font-semibold text-white shadow-[var(--shadow-float)]">
        {message}
      </div>
    </div>
  );
}

export default function MapPage() {
  const storePois = useGameStore((s) => (s.pois.length > 0 ? s.pois : POIS));
  const tileCrs = useGameStore((s) => s.tileCrs);
  const tileAttribution = useGameStore((s) => s.tileAttribution);
  const startCheckin = useGameStore((s) => s.startCheckin);
  const finishCheckin = useGameStore((s) => s.finishCheckin);
  const reloadData = useGameStore((s) => s.reloadData);
  const desktop = useMediaQuery('(min-width: 1024px)');
  const viewportHeight = useViewportHeight();
  const [searchParams] = useSearchParams();
  const linkedPoiId = searchParams.get('poi');
  const geo = useGeolocation({ watch: true });
  const [destinationId, setDestinationId] = useState<string | null>(linkedPoiId ?? POIS[0]?.id ?? null);
  const [startId, setStartId] = useState<string | null>('current');
  const [snap, setSnap] = useState<SheetSnap>('half');
  const [mapFailed, setMapFailed] = useState(false);
  const [focus, setFocus] = useState<FocusState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dwell, setDwell] = useState<DwellState | null>(null);
  const [reward, setReward] = useState<{ poiName: string; packType: Poi['packType'] } | null>(null);
  const [rewardFxKey, setRewardFxKey] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const mapRef = useRef<L.Map | null>(null);
  const requestedRef = useRef(false);
  const initialFocusRef = useRef(Boolean(linkedPoiId));
  const deepLinkAppliedRef = useRef(false);
  const samplesRef = useRef<GeoPoint[]>([]);
  const positionRef = useRef(geo.position);
  const dwellRef = useRef<DwellState | null>(null);
  const lastFocusPointRef = useRef<{ point: LatLng; zoom: number } | null>(null);
  // 上次实际用于重飞的 padding，用于阈值判断避免视口微动时反复重飞。
  const lastPaddingRef = useRef(0);
  const finishingRef = useRef(false);
  const lastAttemptRef = useRef<Record<string, number>>({});
  const lastRewardRef = useRef<{ poiId: string; at: number } | null>(null);
  const poiSignature = storePois.map((poi) => poi.id).join('|');

  positionRef.current = geo.position;
  dwellRef.current = dwell;

  // Keep every geolocation event; some browsers emit only one event while the
  // user stands still, so the dwell tick below also records heartbeats.
  useEffect(() => {
    const latest = geo.samples[geo.samples.length - 1];
    if (!latest) return;
    samplesRef.current = [...samplesRef.current.slice(-179), latest];
  }, [geo.samples]);

  const pois = useMemo(() => (storePois.length > 0 ? storePois : POIS), [storePois, poiSignature]);
  const destination = useMemo(
    () => pois.find((poi) => poi.id === destinationId) ?? pois[0] ?? null,
    [pois, destinationId],
  );

  const focusOn = useCallback((point: LatLng, zoom: number, targetSnap: SheetSnap) => {
    lastFocusPointRef.current = { point, zoom };
    setFocus({
      point,
      zoom,
      paddingBottom: desktop ? 0 : sheetHeightFor(targetSnap, viewportHeight),
      nonce: Date.now(),
    });
  }, [desktop, viewportHeight]);

  // Deep link from the collection page: /play/map?poi=<id> opens that POI as
  // the destination and frames it instead of the user's current position.
  useEffect(() => {
    if (!linkedPoiId || deepLinkAppliedRef.current) return;
    const poi = pois.find((item) => item.id === linkedPoiId);
    if (!poi) return;
    deepLinkAppliedRef.current = true;
    initialFocusRef.current = true;
    setDestinationId(poi.id);
    setSnap('half');
    focusOn(poiToTile({ lat: poi.lat, lng: poi.lng }, tileCrs), 16, 'half');
  }, [linkedPoiId, pois, focusOn, tileCrs]);

  // 围栏/奖励动效只在进入点位后才用到 gsap；落地页空闲时预取，避免进点位时现下载。
  useEffect(() => {
    if (typeof window.requestIdleCallback !== 'function') return;
    const id = window.requestIdleCallback(() => {
      void prefetchGsap();
    }, { timeout: 6000 });
    return () => window.cancelIdleCallback(id);
  }, []);

  const userWgs: LatLng | null = geo.position ? { lat: geo.position.lat, lng: geo.position.lng } : null;
  const userGcj: LatLng | null = geo.position
    ? wgs84ToGcj02({ lat: geo.position.lat, lng: geo.position.lng })
    : null;

  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    void geo.request();
  }, [geo]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // After a reward, clear the banner and re-arm fence detection so the same
  // POI can trigger another stay (the server enforces daily limits).
  useEffect(() => {
    if (!reward) return;
    const timer = window.setTimeout(() => {
      setReward(null);
      setRetryTick((value) => value + 1);
    }, 16_000);
    return () => window.clearTimeout(timer);
  }, [reward]);

  useEffect(() => {
    if (!destinationId) return;
    setStartId((current) => (current === destinationId ? 'current' : current));
  }, [destinationId]);

  useEffect(() => {
    if (!userWgs || initialFocusRef.current) return;
    initialFocusRef.current = true;
    focusOn(wgsToTile(userWgs, tileCrs), 16, snap);
  }, [userWgs, snap, focusOn, tileCrs]);

  // Re-frame the last target when the sheet changes height so the selected
  // point stays in the upper visible map area instead of under the sheet.
  // 视口每变化 1px 都会触发本效果，重飞又很昂贵：padding 变化小于 24px 时忽略。
  useEffect(() => {
    const last = lastFocusPointRef.current;
    if (!last) return;
    const padding = desktop ? 0 : sheetHeightFor(snap, viewportHeight);
    if (Math.abs(padding - lastPaddingRef.current) < 24) return;
    lastPaddingRef.current = padding;
    setFocus({
      point: last.point,
      zoom: last.zoom,
      paddingBottom: padding,
      nonce: Date.now(),
    });
  }, [snap, desktop, viewportHeight]);

  const startPoi = startId && startId !== 'current' ? pois.find((poi) => poi.id === startId) ?? null : null;
  const startGcj: LatLng | null = useMemo(
    () => (startId === 'current' ? userGcj : startPoi ? { lat: startPoi.lat, lng: startPoi.lng } : null),
    [startId, startPoi, userGcj],
  );
  const startWgs: LatLng | null = useMemo(
    () =>
      startId === 'current'
        ? userWgs
        : startPoi
          ? gcj02ToWgs84({ lat: startPoi.lat, lng: startPoi.lng })
          : null,
    [startId, startPoi, userWgs],
  );

  const insidePoi = useMemo(() => {
    if (!userGcj) return null;
    let best: { poi: Poi; distance: number } | null = null;
    for (const poi of pois) {
      const distance = haversineM(userGcj, { lat: poi.lat, lng: poi.lng });
      if (distance <= poi.radiusM && (!best || distance < best.distance)) best = { poi, distance };
    }
    return best?.poi ?? null;
  }, [userGcj, pois]);

  // Automatically start a stay when the user is inside a POI fence.
  useEffect(() => {
    if (!insidePoi || dwell) return;
    const now = Date.now();
    if (now - (lastAttemptRef.current[insidePoi.id] ?? 0) < 8000) return;
    if (lastRewardRef.current?.poiId === insidePoi.id && now - lastRewardRef.current.at < 15000) return;
    lastAttemptRef.current[insidePoi.id] = now;
    let cancelled = false;
    void (async () => {
      const log = await startCheckin(insidePoi.id);
      if (cancelled || !log || dwellRef.current) return;
      setReward(null);
      const requiredSec = log.staySec ?? insidePoi.staySec ?? 900;
      const startedAt = Date.now();
      // Anchor the sample window at the exact start of the dwell so the
      // server-side stay calculation cannot miss the first few seconds.
      const startPoint = positionRef.current;
      if (startPoint) {
        samplesRef.current = [...samplesRef.current.slice(-179), { ...startPoint, timestamp: startedAt }];
      }
      setDwell({
        checkinId: log.id,
        poiId: insidePoi.id,
        poiName: insidePoi.name,
        packType: insidePoi.packType,
        requiredSec,
        startedAt,
        remaining: requiredSec,
      });
      setToast(`已进入${insidePoi.name}范围，驻留约 ${formatDuration(requiredSec)}后获得卡包`);
    })();
    return () => {
      cancelled = true;
    };
  }, [insidePoi, dwell, startCheckin, retryTick]);

  // Leaving the fence cancels the current stay.
  useEffect(() => {
    if (!dwell) return;
    if (!insidePoi || insidePoi.id !== dwell.poiId) {
      setDwell(null);
      setToast('已离开景点范围，停留计时结束');
    }
  }, [insidePoi, dwell?.poiId]);

  const finishDwell = async (current: DwellState) => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    const toSample = (sample: GeoPoint) => {
      const gcj = wgs84ToGcj02({ lat: sample.lat, lng: sample.lng });
      return { lat: gcj.lat, lng: gcj.lng, accuracyM: sample.accuracy, speedKmh: 0, tMs: sample.timestamp };
    };
    const samples = samplesRef.current
      .filter((sample) => sample.timestamp >= current.startedAt - 10_000)
      .map(toSample);
    // Close the sample window at finish time; without this the final
    // heartbeat can sit a few hundred ms short of the required span.
    if (positionRef.current) {
      samples.push(toSample({ ...positionRef.current, timestamp: Date.now() }));
    }
    const ok = await finishCheckin(current.checkinId, samples);
    finishingRef.current = false;
    setDwell(null);
    if (ok) {
      lastRewardRef.current = { poiId: current.poiId, at: Date.now() };
      setReward({ poiName: current.poiName, packType: current.packType });
      setRewardFxKey((value) => value + 1);
      await reloadData();
      // 停留校验通过并拿到卡包：通知剧情系统（服务端核验 checkin_success）。
      void useStoryStore.getState().completeCurrentStep();
    } else {
      setToast('停留校验未通过，请保持在景点范围内');
    }
  };

  // Tick the current stay and finish automatically when the random target is reached.
  useEffect(() => {
    if (!dwell || dwell.finishing) return;
    const tick = () => {
      const point = positionRef.current;
      const last = samplesRef.current[samplesRef.current.length - 1];
      if (point && (!last || Date.now() - last.timestamp > 3000)) {
        samplesRef.current = [...samplesRef.current.slice(-179), { ...point, timestamp: Date.now() }];
      }
      const elapsed = Math.floor((Date.now() - dwell.startedAt) / 1000);
      const remaining = Math.max(0, dwell.requiredSec - elapsed);
      setDwell((prev) => (prev && !prev.finishing ? { ...prev, remaining } : prev));
      if (remaining <= 0) {
        setDwell((prev) => (prev ? { ...prev, finishing: true } : prev));
        void finishDwell(dwell);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [dwell?.checkinId, dwell?.finishing]);

  const startCandidates: RouteCandidate[] = useMemo(() => {
    const origin = userGcj;
    const list = pois
      .filter((poi) => poi.id !== destination?.id)
      .map((poi) => ({
        poi,
        distance: origin ? haversineM(origin, { lat: poi.lat, lng: poi.lng }) : Number.POSITIVE_INFINITY,
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 8);
    return [
      { key: 'current', label: '当前位置', hint: '使用设备定位' },
      ...list.map((item) => ({
        key: item.poi.id,
        label: item.poi.name,
        hint: origin ? `${formatDistance(item.distance)} · 作为起点` : '作为起点',
      })),
    ];
  }, [pois, destination?.id, userGcj]);

  const destinationCandidates: RouteCandidate[] = useMemo(
    () =>
      pois.map((poi) => ({
        key: poi.id,
        label: poi.name,
        hint: `${poi.level} 级 · ${poi.theme}`,
      })),
    [pois],
  );

  const activeKey = startId;
  const activeLabel = startId === 'current' ? '当前位置' : startPoi?.name ?? '未选择起点';

  const distanceM = startGcj && destination ? haversineM(startGcj, { lat: destination.lat, lng: destination.lng }) : null;
  const navHref = destination
    ? amapNavigationUrl(
        { lat: destination.lat, lng: destination.lng, name: destination.name },
        startGcj ? { ...startGcj, name: activeLabel } : null,
        'walk',
      )
    : '#';

  const controlsBottom = snap === 'peek' ? (desktop ? 18 : 88) : desktop ? 18 : sheetHeightFor(snap, viewportHeight) + 14;

  const focusDestination = (poi: Poi, targetSnap: SheetSnap = snap) => {
    focusOn(poiToTile({ lat: poi.lat, lng: poi.lng }, tileCrs), 16, targetSnap);
  };

  const chooseDestination = (id: string) => {
    const poi = pois.find((item) => item.id === id);
    if (!poi) return;
    setDestinationId(poi.id);
    if (startId === poi.id) setStartId('current');
    setSnap('half');
    focusDestination(poi, 'half');
  };

  const cycleDestination = (direction: 1 | -1) => {
    if (!destination) return;
    const index = pois.findIndex((poi) => poi.id === destination.id);
    const next = (index + direction + pois.length) % pois.length;
    chooseDestination(pois[next].id);
  };

  const cycleStart = (direction: 1 | -1) => {
    if (startCandidates.length === 0) return;
    const index = startCandidates.findIndex((item) => item.key === activeKey);
    const next = index < 0 ? 0 : (index + direction + startCandidates.length) % startCandidates.length;
    setStartId(startCandidates[next].key);
  };

  const locate = async () => {
    const point = await geo.request();
    if (!point) {
      setToast(geo.error ?? '定位失败，请检查定位权限');
      return;
    }
    focusOn(wgsToTile(point, tileCrs), 17, snap);
    setToast('已定位到你');
  };

  const openMap = () => {
    setSnap('peek');
    window.setTimeout(() => mapRef.current?.invalidateSize(), 320);
  };

  const restorePanel = () => {
    setSnap('half');
    window.setTimeout(() => mapRef.current?.invalidateSize(), 340);
  };

  const fenceActive = Boolean(insidePoi);
  const shopOpen = useStoryUnlocks().includes('shop');
  const actionButtons = (
    <>
      {shopOpen && (
        <Link
          to="/play/shop"
          className="flex h-12 flex-1 items-center justify-center rounded-full border bg-[var(--surface-100)] text-[15px] font-bold transition-colors hover:bg-[var(--surface-50)]"
          style={{ borderColor: 'var(--ink-900)', color: 'var(--ink-900)' }}
        >
          商店
        </Link>
      )}
      <a
        href={navHref}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-12 flex-1 items-center justify-center rounded-full bg-[var(--ink-900)] text-[15px] font-bold text-white transition-colors hover:bg-[var(--ink-700)]"
      >
        开始导航 →
      </a>
    </>
  );
  const sheetFooter = (
    <div>
      <div className="flex gap-3">{actionButtons}</div>
      <div className="mt-3 flex items-center justify-between text-[9px]" style={{ color: 'var(--ink-300)' }}>
        <span>© {tileAttribution}</span>
      </div>
    </div>
  );
  const sheetContent = destination ? (
    <div className="flex flex-col">
      {reward && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-[18px] border p-3.5" style={{ borderColor: 'var(--gold)', background: 'rgba(201,162,39,0.08)' }}>
          <div className="min-w-0">
            <div className="text-[13px] font-black">获得 {reward.packType} 级卡包</div>
            <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--ink-500)' }}>{reward.poiName} · 已放入开包页</div>
          </div>
          <Link to="/play/packs" className="shrink-0 rounded-full bg-[var(--ink-900)] px-3 py-2 text-[11px] font-bold text-white">去开包</Link>
        </div>
      )}
      {dwell ? (
        <div className="mb-4 rounded-[18px] border p-3.5" style={{ borderColor: fenceActive ? '#D66818' : 'var(--gold)', background: fenceActive ? 'rgba(214,104,24,0.08)' : 'rgba(201,162,39,0.08)' }}>
          <div className="flex items-center justify-between gap-3 text-[12px] font-bold">
            <span>正在 {dwell.poiName} 停留</span>
            <span style={{ color: fenceActive ? '#B8520E' : 'var(--gold)' }}>{formatRemaining(dwell.remaining)}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/70">
            <div className="h-full rounded-full transition-[width] duration-1000 ease-linear" style={{ width: `${((dwell.requiredSec - dwell.remaining) / dwell.requiredSec) * 100}%`, background: fenceActive ? '#E27F2E' : 'var(--gold)' }} />
          </div>
          <div className="mt-1.5 text-[10px]" style={{ color: 'var(--ink-500)' }}>保持在景点范围内，计时结束后卡包自动发放</div>
        </div>
      ) : insidePoi ? (
        <div className="mb-4 rounded-[18px] border px-3.5 py-2.5 text-[11px]" style={{ borderColor: 'rgba(214,104,24,0.28)', background: 'rgba(214,104,24,0.06)', color: '#9A4A0A' }}>
          已进入 {insidePoi.name} 范围，正在准备驻留计时…
        </div>
      ) : null}
      <StoryMapBanner />
      <div className="order-2 mt-7 lg:order-1 lg:mt-0">
        <PlaceCard poi={destination} distanceText={distanceM ? formatDistance(distanceM) : undefined} walkText={distanceM ? `${walkMinutes(distanceM)} 分钟` : undefined} />
      </div>
      <div className="order-1 lg:order-2 lg:mt-6">
        <RoutePicker
          startCandidates={startCandidates}
          startKey={activeKey}
          destination={destination}
          destinationCandidates={destinationCandidates}
          onSelectStart={(key) => setStartId(key)}
          onCycleStart={cycleStart}
          onSelectDestination={chooseDestination}
          onCycleDestination={cycleDestination}
        />
      </div>
      {!desktop && (
        <>
          <div className="mt-3 flex gap-3">{actionButtons}</div>
          <div className="mt-2 flex items-center justify-between pb-1 text-[9px]" style={{ color: 'var(--ink-300)' }}>
            <span>© {tileAttribution}</span>
          </div>
        </>
      )}
    </div>
  ) : null;

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[var(--surface-50)] lg:grid ${
        snap === 'peek'
          ? 'lg:grid-cols-1'
          : 'lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_460px] 2xl:grid-cols-[minmax(0,1fr)_500px]'
      }`}
    >
      <div className="absolute inset-0 lg:relative lg:inset-auto lg:h-full">
        {!mapFailed ? (
          <MapCanvas
            pois={pois}
            destinationId={destinationId}
            userPoint={userWgs}
            startPoint={startWgs}
            focus={focus}
            tileCrs={tileCrs}
            tileAttribution={tileAttribution}
            onSelect={(id) => chooseDestination(id)}
            onMapClick={() => setSnap('peek')}
            onMapReady={(map) => {
              mapRef.current = map;
              if (userWgs) {
                const point = wgsToTile(userWgs, tileCrs);
                map.setView([point.lat, point.lng], 16, { animate: false });
              } else if (!linkedPoiId && pois.length > 0) {
                const bounds = L.latLngBounds(pois.map((poi) => poiToTile({ lat: poi.lat, lng: poi.lng }, tileCrs)));
                map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
              }
              window.setTimeout(() => map.invalidateSize(), 120);
            }}
            onTileError={() => setMapFailed(true)}
          />
        ) : (
          <section className="h-full overflow-y-auto px-5 pb-40 pt-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-[13px] font-bold" style={{ color: 'var(--ink-500)' }}>
                福州点位 · 地图底图加载失败
              </h2>
              <button
                type="button"
                onClick={() => setMapFailed(false)}
                className="shrink-0 rounded-full border border-[var(--line-200)] bg-[var(--surface-0)] px-3 py-1.5 text-[11px] font-bold"
              >
                重试地图
              </button>
            </div>
            <ul className="space-y-3">
              {pois.map((poi) => (
                <li key={poi.id}>
                  <button
                    type="button"
                    onClick={() => chooseDestination(poi.id)}
                    className="flex w-full items-center justify-between rounded-[16px] border border-[var(--line-200)] bg-[var(--surface-0)] px-4 py-3 text-left"
                  >
                    <div>
                      <div className="text-[15px] font-bold">{poi.name}</div>
                      <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-500)' }}>
                        {poi.level} 级 · {poi.theme} · 停留后自动获得卡包
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full px-2 py-1 text-[10px] font-bold text-white" style={{ background: poi.level === 'S' ? 'var(--gold)' : poi.level === 'A' ? 'var(--teal)' : '#8E8E93' }}>
                      {poi.level}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <FenceAmbience active={Boolean(insidePoi)} poiName={insidePoi?.name} remainingSec={dwell?.remaining} />

        <Link
          to="/play/hub"
          className="absolute right-4 top-[calc(12px+env(safe-area-inset-top))] z-30 inline-flex h-9 items-center gap-1.5 rounded-full border border-white/70 bg-white/95 px-3.5 text-[12px] font-bold text-[var(--ink-900)] shadow-[0_6px_18px_rgba(0,0,0,0.14)] backdrop-blur transition-colors hover:bg-white lg:left-[72px] lg:right-auto lg:top-4"
        >
          3D 箱庭
        </Link>

        {desktop && (
          <div className="absolute left-4 top-4 z-30 flex flex-col items-center gap-2">
            <StoryMapButton />
            <div className="flex flex-col overflow-hidden rounded-[16px] border border-white/70 bg-white/95 shadow-[0_8px_22px_rgba(0,0,0,0.14)] backdrop-blur">
            <button type="button" aria-label="放大地图" onClick={() => mapRef.current?.zoomIn()} className="flex h-10 w-10 items-center justify-center text-[18px] font-medium text-[var(--ink-900)] transition-colors hover:bg-[var(--surface-50)]">
              +
            </button>
            <span className="mx-auto h-px w-6" style={{ background: 'var(--line-200)' }} />
            <button type="button" aria-label="缩小地图" onClick={() => mapRef.current?.zoomOut()} className="flex h-10 w-10 items-center justify-center text-[18px] font-medium text-[var(--ink-900)] transition-colors hover:bg-[var(--surface-50)]">
              −
            </button>
            <span className="mx-auto h-px w-6" style={{ background: 'var(--line-200)' }} />
            <button type="button" aria-label="定位到我的位置" onClick={() => void locate()} className="flex h-10 w-10 items-center justify-center text-[var(--ink-900)] transition-colors hover:bg-[var(--surface-50)]">
              <IconLocate size={18} />
            </button>
          </div>
        </div>
        )}

        {!desktop && (
          <div
            className="absolute left-4 z-30 flex flex-col gap-2 transition-[bottom] duration-300 ease-out"
            style={{ bottom: controlsBottom }}
          >
            <StoryMapButton />
            <button
              type="button"
              aria-label="定位到我的位置"
              onClick={() => void locate()}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/70 bg-white/95 text-[var(--ink-900)] shadow-[0_6px_18px_rgba(0,0,0,0.14)] backdrop-blur"
            >
              <IconLocate size={20} />
            </button>
            <span className="rounded-full bg-white/85 px-2 py-0.5 text-center text-[9px] font-semibold shadow-sm backdrop-blur" style={{ color: 'var(--ink-500)' }}>
              {geo.position
                ? '我的位置'
                : geo.status === 'locating'
                  ? '申请定位中…'
                  : geo.status === 'denied'
                    ? '点击重新授权'
                    : geo.status === 'unavailable'
                      ? '定位不可用'
                      : '点击定位'}
            </span>
          </div>
        )}

        {!desktop && snap !== 'peek' && (
          <button
            type="button"
            onClick={openMap}
            className="absolute right-4 z-30 rounded-full bg-white px-4 py-2.5 text-[12px] font-bold shadow-[0_4px_14px_rgba(0,0,0,0.12)] transition-[bottom] duration-300"
            style={{ bottom: controlsBottom }}
          >
            展开地图
          </button>
        )}

        {desktop && snap !== 'peek' && (
          <button
            type="button"
            onClick={openMap}
            className="absolute right-4 top-4 z-30 rounded-full border border-white/70 bg-white/95 px-4 py-2 text-[12px] font-bold shadow-[0_4px_14px_rgba(0,0,0,0.12)] backdrop-blur transition-colors hover:bg-white"
          >
            展开地图
          </button>
        )}

        {snap === 'peek' && (
          <button
            type="button"
            onClick={restorePanel}
            className="absolute inset-x-0 z-30 mx-auto flex w-fit items-center gap-2 rounded-full bg-[var(--ink-900)] px-4 py-2.5 text-[12px] font-bold text-white shadow-[0_8px_22px_rgba(0,0,0,0.25)]"
            style={{ bottom: controlsBottom }}
          >
            <IconChevronUp size={14} />
            查看{destination ? destination.name : '地点'}
          </button>
        )}

        {reward && <PackRewardFX key={`${rewardFxKey}-${reward.packType}`} packType={reward.packType} poiName={reward.poiName} />}
        <Toast message={toast} />
      </div>

      {destination && snap !== 'peek' && (
        <MapSheet
          snap={snap}
          viewportHeight={viewportHeight}
          desktop={desktop}
          fenceActive={Boolean(insidePoi)}
          header={
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold tracking-[2px]" style={{ color: 'var(--gold)' }}>MAP · 出行计划</div>
                <div className="font-display mt-1 text-[20px] font-black">路线与目的地</div>
              </div>
              <span className="rounded-full bg-[var(--surface-50)] px-2.5 py-1 text-[10px] font-black" style={{ color: 'var(--ink-500)' }}>
                {destination.level} 级点位
              </span>
            </div>
          }
          footer={sheetFooter}
          onSnapChange={(next) => {
            setSnap(next);
            window.setTimeout(() => mapRef.current?.invalidateSize(), 340);
          }}
        >
          {sheetContent}
        </MapSheet>
      )}

    </div>
  );
}
