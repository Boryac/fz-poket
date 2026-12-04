import { useCallback, useEffect, useRef, useState } from 'react';

export interface DeviceOrientationState {
  /** beta: 前后倾斜（-180~180，屏幕躺平时约 ±90）；gamma: 左右倾斜（-90~90）。 */
  beta: number;
  gamma: number;
}

export type OrientationPermission = 'unknown' | 'granted' | 'denied' | 'unavailable';

interface Options {
  /** 是否启用陀螺仪；默认 true。桌面/无传感器设备自动降级为 null。 */
  enabled?: boolean;
}

/**
 * useDeviceOrientation — 陀螺仪（设备方向）权限与姿态读取。
 * iOS 13+ 需用户手势触发 DeviceOrientationEvent.requestPermission()；
 * 安卓/桌面直接监听 deviceorientation；不支持时静默降级（tilt 保持 null）。
 */
export function useDeviceOrientation({ enabled = true }: Options = {}) {
  const [orientation, setOrientation] = useState<DeviceOrientationState | null>(null);
  const [permission, setPermission] = useState<OrientationPermission>('unknown');
  const listenerRef = useRef<((e: DeviceOrientationEvent) => void) | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined' || typeof window.DeviceOrientationEvent === 'undefined') {
      setPermission('unavailable');
      return;
    }
    // iOS 13+ 需要 requestPermission()，普通监听不生效；先标记 unknown 等 request()。
    const isIOS = typeof (window.DeviceOrientationEvent as unknown as { requestPermission?: unknown }).requestPermission === 'function';
    if (isIOS) {
      setPermission('unknown');
      return;
    }
    setPermission('granted');
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      setOrientation({ beta: e.beta, gamma: e.gamma });
    };
    listenerRef.current = onOrient;
    window.addEventListener('deviceorientation', onOrient, true);
    return () => {
      if (listenerRef.current) {
        window.removeEventListener('deviceorientation', listenerRef.current, true);
        listenerRef.current = null;
      }
    };
  }, [enabled]);

  const request = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined' || typeof window.DeviceOrientationEvent === 'undefined') {
      setPermission('unavailable');
      return false;
    }
    const requestPermission = (window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<string>;
    }).requestPermission;
    if (typeof requestPermission === 'function') {
      try {
        const result = await requestPermission();
        if (result === 'granted') {
          setPermission('granted');
          const onOrient = (e: DeviceOrientationEvent) => {
            if (e.beta == null || e.gamma == null) return;
            setOrientation({ beta: e.beta, gamma: e.gamma });
          };
          listenerRef.current = onOrient;
          window.addEventListener('deviceorientation', onOrient, true);
          return true;
        }
        setPermission('denied');
        return false;
      } catch {
        setPermission('denied');
        return false;
      }
    }
    // 非 iOS：直接监听
    setPermission('granted');
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      setOrientation({ beta: e.beta, gamma: e.gamma });
    };
    listenerRef.current = onOrient;
    window.addEventListener('deviceorientation', onOrient, true);
    return true;
  }, []);

  return { orientation, permission, request };
}
