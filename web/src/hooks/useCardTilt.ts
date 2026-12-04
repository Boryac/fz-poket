import { useCallback, useEffect, useState } from 'react';
import { useDeviceOrientation } from './useDeviceOrientation';

export interface CardTilt {
  /** 卡面 rotateX/rotateY（度），clamp ±25。 */
  rx: number;
  ry: number;
  /** 是否处于活跃倾斜（用于粒子流动方向判断）。 */
  active: boolean;
}

/**
 * useCardTilt — 卡片检视倾角双通道：陀螺仪（设备方向）优先，桌面/无传感器降级为指针。
 * 指针通道兼容 mousemove（桌面）与 pointermove（触屏），解决 card-foil tilt 仅 mousemove 的问题。
 */
export function useCardTilt() {
  const { orientation, permission, request } = useDeviceOrientation({ enabled: true });
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [gyroActive, setGyroActive] = useState(false);
  const [tilt, setTilt] = useState<CardTilt>({ rx: 0, ry: 0, active: false });

  useEffect(() => {
    if (orientation && permission === 'granted') {
      setGyroActive(true);
    }
  }, [orientation, permission]);

  const onPointerMove = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setPointer({
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    });
  }, []);

  const onPointerLeave = useCallback(() => setPointer(null), []);

  // 陀螺仪通道：beta 前后倾斜（±90 为竖直），gamma 左右倾斜。
  useEffect(() => {
    if (!orientation || permission !== 'granted') return;
    const gx = Math.max(-25, Math.min(25, (orientation.beta - 45) * (25 / 45)));
    const gy = Math.max(-25, Math.min(25, orientation.gamma * (25 / 45)));
    setTilt({ rx: gx, ry: gy, active: Math.abs(gx) + Math.abs(gy) > 2 });
  }, [orientation, permission]);

  // 指针通道兜底（无陀螺仪/桌面）：x/y 归一化 → rotateX/rotateY。
  useEffect(() => {
    if (gyroActive) return;
    if (pointer == null) {
      setTilt((prev) => ({ ...prev, active: false }));
      return;
    }
    const rx = Math.max(-25, Math.min(25, (pointer.y - 0.5) * -50));
    const ry = Math.max(-25, Math.min(25, (pointer.x - 0.5) * 50));
    setTilt({ rx, ry, active: Math.abs(rx) + Math.abs(ry) > 2 });
  }, [pointer, gyroActive]);

  return { tilt, permission, request, onPointerMove, onPointerLeave };
}
