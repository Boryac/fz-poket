import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLng } from '@/lib/geo';

export interface GeoPoint extends LatLng {
  accuracy: number;
  timestamp: number;
}

export type GeoStatus = 'idle' | 'locating' | 'granted' | 'denied' | 'unavailable';

export type GeoPermission = 'unknown' | 'prompt' | 'granted' | 'denied';

interface Options {
  /** Continuously collect samples while true (used for stay validation). */
  watch?: boolean;
}

export function useGeolocation({ watch = false }: Options = {}) {
  const [position, setPosition] = useState<GeoPoint | null>(null);
  const [samples, setSamples] = useState<GeoPoint[]>([]);
  const [status, setStatus] = useState<GeoStatus>('idle');
  const [permission, setPermission] = useState<GeoPermission>('unknown');
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const stopWatch = useCallback(() => {
    if (watchIdRef.current !== null) {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startWatch = useCallback(() => {
    if (!watch || typeof navigator === 'undefined' || !navigator.geolocation) return;
    if (watchIdRef.current !== null) return;
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const point: GeoPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        };
        setPosition(point);
        setStatus('granted');
        setPermission('granted');
        setSamples((prev) => [...prev.slice(-119), point]);
      },
      (err) => {
        const denied = err.code === err.PERMISSION_DENIED;
        setStatus(denied ? 'denied' : 'unavailable');
        if (denied) setPermission('denied');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 },
    );
  }, [watch]);

  const request = useCallback(async (): Promise<GeoPoint | null> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable');
      setError('当前浏览器不支持定位');
      return null;
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setStatus('unavailable');
      setError('当前为 HTTP 访问，浏览器要求 HTTPS 才能使用定位');
      return null;
    }
    setStatus('locating');
    setError(null);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const point: GeoPoint = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
            timestamp: pos.timestamp,
          };
          setPosition(point);
          setStatus('granted');
          setPermission('granted');
          resolve(point);
        },
        (err) => {
          const denied = err.code === err.PERMISSION_DENIED;
          setStatus(denied ? 'denied' : 'unavailable');
          setPermission(denied ? 'denied' : 'prompt');
          setError(denied ? '未授权定位，请在浏览器设置中开启' : '定位失败，请稍后重试');
          resolve(null);
        },
        // Every page entry calls this once; maximumAge: 0 forces a fresh fix
        // instead of reusing a position from a previous visit.
        { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
      );
    });
  }, []);

  // Read the browser permission state once so the UI can explain whether a
  // prompt can still be shown (prompt) or must be changed in site settings.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions) return;
    let active = true;
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((result) => {
        if (active) setPermission(result.state as GeoPermission);
      })
      .catch(() => {
        /* Permissions API not available — request() still triggers the prompt. */
      });
    return () => {
      active = false;
    };
  }, []);

  // Start the continuous watch only after a successful initial fix. Starting
  // watchPosition and getCurrentPosition together can cause the browser to
  // open two permission flows, so the initial user-visible request wins.
  useEffect(() => {
    if (!watch || status !== 'granted') return;
    startWatch();
    return stopWatch;
  }, [watch, status, startWatch, stopWatch]);

  return { position, samples, status, permission, error, request };
}
