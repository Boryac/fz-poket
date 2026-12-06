import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { Poi } from '@/types';
import { poiToTile, wgsToTile, type LatLng, type TileCrs } from '@/lib/geo';

const LABEL_OFFSET: Record<string, [number, number]> = {
  'poi-wuta': [58, 16],
  'poi-baita': [-64, -4],
};

const TILE_URL = import.meta.env.VITE_TILE_URL || '/tiles/{z}/{x}/{y}.png';

function createPoiIcon(poi: Poi, active: boolean): L.DivIcon {
  if (poi.level === 'B' && !active) {
    return L.divIcon({
      className: '',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `<span style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:10px;height:10px;border-radius:999px;background:#8E8E93;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.2);pointer-events:auto;"></span>`,
    });
  }
  const dot = active ? '#C9A227' : poi.level === 'B' ? '#B9B9BE' : '#0A0A0B';
  const bg = active ? '#0A0A0B' : '#FFFFFF';
  const fg = active ? '#FFFFFF' : '#0A0A0B';
  const border = active ? '#0A0A0B' : '#E4E4E7';
  const label = `${poi.name} · ${poi.level}${active ? '级' : ''}`;
  const [dx, dy] = LABEL_OFFSET[poi.id] ?? [0, 0];
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `<span style="
      position:absolute;left:0;top:0;transform:translate(calc(-50% + ${dx}px), calc(-100% + ${dy}px));
      display:inline-flex;align-items:center;gap:7px;padding:6px 13px;
      border-radius:999px;border:1px solid ${border};background:${bg};color:${fg};
      box-shadow:0 4px 14px rgba(0,0,0,0.14);white-space:nowrap;
      font:600 12px/1.2 var(--font);pointer-events:auto;cursor:pointer;">
      <span style="width:7px;height:7px;border-radius:999px;background:${dot};display:inline-block;"></span>${label}</span>`,
  });
}

interface FocusTarget {
  point: LatLng;
  zoom: number;
  paddingBottom: number;
  nonce: number;
}

interface Props {
  pois: Poi[];
  destinationId: string | null;
  userPoint: LatLng | null;
  startPoint: LatLng | null;
  focus: FocusTarget | null;
  tileCrs: TileCrs;
  tileAttribution: string;
  onSelect: (id: string) => void;
  onMapClick: () => void;
  onMapReady: (map: L.Map) => void;
  onTileError: () => void;
}

export function MapCanvas({
  pois,
  destinationId,
  userPoint,
  startPoint,
  focus,
  tileCrs,
  tileAttribution,
  onSelect,
  onMapClick,
  onMapReady,
  onTileError,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const userRef = useRef<L.Marker | null>(null);
  const startRef = useRef<L.Marker | null>(null);
  const lineRef = useRef<L.Polyline | null>(null);
  const tileErrorsRef = useRef(0);
  const tileLoadedRef = useRef(false);
  const onSelectRef = useRef(onSelect);
  const onMapClickRef = useRef(onMapClick);
  const poisRef = useRef(pois);
  const destinationRef = useRef(destinationId);
  const tileAttributionRef = useRef(tileAttribution);
  const initialCenterRef = useRef<LatLng | null>(null);

  onSelectRef.current = onSelect;
  onMapClickRef.current = onMapClick;
  poisRef.current = pois;
  destinationRef.current = destinationId;
  tileAttributionRef.current = tileAttribution;
  if (!initialCenterRef.current) {
    initialCenterRef.current = userPoint ? wgsToTile(userPoint, tileCrs) : poiToTile({ lat: 26.08, lng: 119.3 }, tileCrs);
  }

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initial = initialCenterRef.current ?? { lat: 26.08, lng: 119.3 };
    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
      center: [initial.lat, initial.lng],
      zoom: 16,
      maxZoom: 19,
      minZoom: 12,
    });
    mapRef.current = map;
    L.tileLayer(TILE_URL, { attribution: `&copy; ${tileAttributionRef.current}`, maxZoom: 19 })
      .on('tileload', () => {
        tileLoadedRef.current = true;
        tileErrorsRef.current = 0;
      })
      .on('tileerror', () => {
        tileErrorsRef.current += 1;
        // A single bad tile must not blank the whole map; only fall back when
        // the initial view has no successful tile at all.
        if (!tileLoadedRef.current && tileErrorsRef.current >= 6) onTileError();
      })
      .addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);
    map.on('click', () => onMapClickRef.current());
    onMapReady(map);

    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(containerRef.current);
    const timer = window.setTimeout(() => map.invalidateSize(), 120);

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      markerLayerRef.current = null;
      markersRef.current.clear();
      userRef.current = null;
      startRef.current = null;
      lineRef.current = null;
    };
  }, []);

  // Rebuild POI markers and fog fences when the point set arrives.
  useEffect(() => {
    const map = mapRef.current;
    const layer = markerLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();
    pois.forEach((poi) => {
      const point = poiToTile({ lat: poi.lat, lng: poi.lng }, tileCrs);
      // 所有等级都画围栏圈：B 级此前只画圆点，500m 围栏在地图上不可见。
      L.circle([point.lat, point.lng], {
        radius: poi.radiusM,
        color: poi.level === 'B' ? '#8E8E93' : '#0A0A0B',
        weight: poi.level === 'B' ? 1 : 1.2,
        dashArray: '7 7',
        fillColor: poi.level === 'B' ? '#8E8E93' : '#0A0A0B',
        fillOpacity: poi.level === 'B' ? 0.04 : 0.02,
        opacity: poi.level === 'B' ? 0.3 : 0.35,
      }).addTo(layer);
      if (poi.level === 'B') {
        L.circleMarker([point.lat, point.lng], {
          radius: 5,
          color: '#FFFFFF',
          weight: 2,
          fillColor: '#8E8E93',
          fillOpacity: 1,
        }).addTo(layer);
      }
      const marker = L.marker([point.lat, point.lng], {
        icon: createPoiIcon(poi, poi.id === destinationRef.current),
        title: poi.name,
      });
      marker.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        onSelectRef.current(poi.id);
      });
      marker.addTo(layer);
      markersRef.current.set(poi.id, marker);
    });
  }, [pois, tileCrs]);

  // Re-style markers when destination changes.
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const poi = poisRef.current.find((item) => item.id === id);
      if (poi) marker.setIcon(createPoiIcon(poi, id === destinationId));
    });
  }, [destinationId]);

  // User marker (WGS-84 from browser).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!userPoint) {
      userRef.current?.remove();
      userRef.current = null;
      return;
    }
    const icon = L.divIcon({
      className: '',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `<span class="map-user-pulse"></span><span class="map-user-dot"></span>`,
    });
    const point = wgsToTile(userPoint, tileCrs);
    if (!userRef.current) {
      userRef.current = L.marker([point.lat, point.lng], { icon, interactive: false }).addTo(map);
    } else {
      userRef.current.setLatLng([point.lat, point.lng]);
      userRef.current.setIcon(icon);
    }
  }, [userPoint, tileCrs]);

  // Start marker + dashed line to destination.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    lineRef.current?.remove();
    lineRef.current = null;
    if (!startPoint) {
      startRef.current?.remove();
      startRef.current = null;
      return;
    }
    const icon = L.divIcon({
      className: '',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
      html: `<span style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);width:14px;height:14px;border-radius:999px;border:3px solid #0A0A0B;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.25)"></span>`,
    });
    const start = wgsToTile(startPoint, tileCrs);
    if (!startRef.current) {
      startRef.current = L.marker([start.lat, start.lng], { icon, interactive: false }).addTo(map);
    } else {
      startRef.current.setLatLng([start.lat, start.lng]);
    }
    const destination = poisRef.current.find((item) => item.id === destinationRef.current);
    if (destination) {
      const target = poiToTile({ lat: destination.lat, lng: destination.lng }, tileCrs);
      lineRef.current = L.polyline(
        [
          [start.lat, start.lng],
          [target.lat, target.lng],
        ],
        { color: '#0A0A0B', weight: 1.4, dashArray: '6 7', opacity: 0.45, interactive: false },
      ).addTo(map);
    }
  }, [startPoint, destinationId, tileCrs]);

  // Focus with vertical offset for the sheet. `paddingBottom` is the full
  // sheet height; shifting the map centre by half of it puts the target at
  // the centre of the visible map area above the sheet.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const zoom = focus.zoom;
    const projected = map.project([focus.point.lat, focus.point.lng], zoom).add([0, focus.paddingBottom / 2]);
    const center = map.unproject(projected, zoom);
    map.flyTo(center, zoom, { duration: 0.75 });
  }, [focus]);

  return <div ref={containerRef} className="absolute inset-0 z-0" role="application" aria-label="福州点位地图" />;
}