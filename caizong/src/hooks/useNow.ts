import { useEffect, useState } from 'react';

/** 秒级时钟：用于尘罐、倒计时与每日次数刷新。 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      window.clearInterval(timer);
      if (document.hidden || document.documentElement.classList.contains('cz-paused')) return;
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    };
    update();
    window.addEventListener('cz-visibility', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('cz-visibility', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [intervalMs]);
  return now;
}
