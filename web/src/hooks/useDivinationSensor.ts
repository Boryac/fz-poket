import { useCallback, useEffect, useRef, useState } from 'react';

export type SensorPermissionState =
  | 'checking'
  | 'needs-purpose'
  | 'active'
  | 'denied'
  | 'unsupported';

interface UseDivinationSensorOptions {
  enabled: boolean;
  onTrigger: (mode: 'shake' | 'flip') => void;
}

type PermissionCapableEvent = {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export function useDivinationSensor({ enabled, onTrigger }: UseDivinationSensorOptions) {
  const [state, setState] = useState<SensorPermissionState>('checking');
  const [purposeOpen, setPurposeOpen] = useState(false);
  const lastTriggerRef = useRef<number>(0);
  const lastAccelRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const lastBetaRef = useRef<number | null>(null);
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  const hasMotion = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  const hasOrient = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  const needsIOSPermission =
    typeof window !== 'undefined' &&
    (typeof (window.DeviceMotionEvent as unknown as PermissionCapableEvent | undefined)?.requestPermission === 'function' ||
      typeof (window.DeviceOrientationEvent as unknown as PermissionCapableEvent | undefined)?.requestPermission === 'function');

  useEffect(() => {
    if (!enabled) return;
    if (!hasMotion && !hasOrient) {
      setState('unsupported');
      return;
    }
    if (needsIOSPermission) {
      setState('needs-purpose');
    } else {
      setState('active');
    }
  }, [enabled, hasMotion, hasOrient, needsIOSPermission]);

  const requestWithPurpose = useCallback(() => {
    if (state === 'active') return;
    if (!hasMotion && !hasOrient) {
      setState('unsupported');
      return;
    }
    setPurposeOpen(true);
  }, [state, hasMotion, hasOrient]);

  const confirmPermissionRequest = useCallback(async () => {
    setPurposeOpen(false);
    try {
      const motionEvt = window.DeviceMotionEvent as unknown as PermissionCapableEvent | undefined;
      const orientEvt = window.DeviceOrientationEvent as unknown as PermissionCapableEvent | undefined;
      let granted = true;
      if (motionEvt?.requestPermission) {
        const res = await motionEvt.requestPermission();
        if (res !== 'granted') granted = false;
      }
      if (granted && orientEvt?.requestPermission) {
        const res = await orientEvt.requestPermission();
        if (res !== 'granted') granted = false;
      }
      setState(granted ? 'active' : 'denied');
    } catch {
      setState('denied');
    }
  }, []);

  const declinePurpose = useCallback(() => {
    setPurposeOpen(false);
    setState('denied');
  }, []);

  useEffect(() => {
    if (!enabled || state !== 'active') return;
    let eventSeen = false;

    // Runtime revocation / desktop-without-sensor fallback: if no sensor events
    // arrive within 4s after user starts waiting, keep button available (and if
    // an event errors, degrade cleanly).
    const fire = (mode: 'shake' | 'flip') => {
      const now = Date.now();
      if (now - lastTriggerRef.current < 1600) return;
      lastTriggerRef.current = now;
      onTriggerRef.current(mode);
    };

    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity ?? e.acceleration;
      if (!acc || (acc.x == null && acc.y == null && acc.z == null)) return;
      eventSeen = true;
      const x = acc.x ?? 0;
      const y = acc.y ?? 0;
      const z = acc.z ?? 0;
      const prev = lastAccelRef.current;
      lastAccelRef.current = { x, y, z };
      if (!prev) return;
      const delta = Math.abs(x - prev.x) + Math.abs(y - prev.y) + Math.abs(z - prev.z);
      if (delta > 22) {
        fire('shake');
      }
    };

    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta == null && e.gamma == null) return;
      eventSeen = true;
      const beta = e.beta ?? 0;
      const prev = lastBetaRef.current;
      lastBetaRef.current = beta;
      if (prev === null) return;
      if (Math.abs(beta - prev) > 95) {
        fire('flip');
      }
    };

    try {
      window.addEventListener('devicemotion', onMotion);
      window.addEventListener('deviceorientation', onOrientation);
    } catch {
      setState('denied');
      return;
    }

    const fallbackTimer = window.setTimeout(() => {
      if (!eventSeen && needsIOSPermission) {
        // Permission was revoked in OS settings at runtime
        setState('denied');
      }
    }, 3500);

    return () => {
      window.clearTimeout(fallbackTimer);
      window.removeEventListener('devicemotion', onMotion);
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, [enabled, state, needsIOSPermission]);

  return {
    sensorState: state,
    purposeOpen,
    requestWithPurpose,
    confirmPermissionRequest,
    declinePurpose,
  };
}
