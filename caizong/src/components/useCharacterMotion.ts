import { useEffect, useRef, useState } from 'react';
import { keyPose, pathTo, type Mark } from '../game/characterMotion';
import type { CharacterAction } from '../game/sceneState';

let atlas: Promise<HTMLImageElement> | undefined;
function loadPoses() {
  if (!atlas) {
    const image = new Image();
    image.src = 'assets/caizong-v1/character/poses.webp';
    atlas = image
      .decode()
      .then(() => image)
      .catch((error) => {
        atlas = undefined;
        throw error;
      });
  }
  return atlas;
}

interface Target extends Mark {
  space: string;
  action: CharacterAction;
  shadow: boolean;
}

export function useCharacterMotion({ space, x, y, width, action, shadow }: Target) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<{ space: string; mark: Mark } | null>(null);
  const [fallback, setFallback] = useState(false);
  const [moving, setMoving] = useState(false);
  const [active, setActive] = useState(true);

  useEffect(() => {
    let visible = !document.documentElement.classList.contains('cz-paused');
    const update = () => setActive(visible && !document.hidden);
    const onVisibility = (event: Event) => {
      visible = (event as CustomEvent<boolean>).detail;
      update();
    };
    update();
    window.addEventListener('cz-visibility', onVisibility);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('cz-visibility', onVisibility);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  useEffect(() => {
    const el = canvas.current;
    const button = el?.parentElement;
    const stage = button?.parentElement;
    const ctx = el?.getContext('2d');
    if (!active || !el || !button || !stage) return;
    if (!ctx) {
      setFallback(true);
      return;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const to = { x, y, width };
    const from = current.current?.space === space && !reduced ? current.current.mark : to;
    const aspect = stage.clientWidth / (stage.clientHeight || 1) || 1;
    let stopped = false;
    let frame = 0;
    let timer = 0;

    loadPoses()
      .then((image) => {
        if (stopped) return;
        const start = performance.now();
        let lastMotion: boolean | undefined;
        const tick = (now: number) => {
          if (stopped) return;
          const elapsed = Math.max(0, now - start);
          const path = pathTo(from, to, aspect, elapsed, action === 'walk_side');
          const { mark, moving: walking, step } = path;
          if (walking || lastMotion !== walking) {
            button.style.left = mark.x * 100 + '%';
            button.style.top = mark.y * 100 + '%';
            button.style.width = mark.width * 100 + '%';
            current.current = { space, mark };
          }
          if (lastMotion !== walking) setMoving(walking);
          lastMotion = walking;
          const phase = Math.sin((elapsed * Math.PI) / 2100);
          const alternate = Math.floor(step) % 2 === 1;
          let pose = keyPose[action];
          let flip = false;
          let lift = 0;
          let tilt = 0;
          if (walking) {
            pose = path.side ? (alternate ? 17 : 13) : path.back ? 19 : 12;
            flip = path.side ? path.flip : alternate;
            lift = 12 * Math.abs(Math.sin(step * Math.PI));
            tilt = 0.038 * Math.sin(step * Math.PI);
          } else if (!reduced) {
            if (action === 'eat' && elapsed % 4200 > 1450) pose = 16;
            if (action === 'wait_stove' && elapsed % 5800 > 4200) pose = 18;
            if (action === 'return' || action === 'idle' || action === 'collect_clover') tilt = phase * 0.015;
          }
          ctx.clearRect(0, 0, 320, 336);
          if (walking || shadow) {
            ctx.save();
            ctx.translate(160, 318);
            ctx.scale(1, 0.18);
            const ground = ctx.createRadialGradient(0, 0, 0, 0, 0, 109);
            ground.addColorStop(0, 'rgba(57,34,13,0.46)');
            ground.addColorStop(1, 'rgba(57,34,13,0)');
            ctx.fillStyle = ground;
            ctx.fillRect(-110, -110, 220, 220);
            ctx.restore();
          }
          ctx.save();
          ctx.translate(160, 318 - lift);
          ctx.rotate(tilt);
          if (flip) ctx.scale(-1, 1);
          if (pose === 15 || pose === 14) ctx.scale(0.82, 0.82);
          const paint = (index: number) => {
            ctx.drawImage(image, (index % 5) * 320, Math.floor(index / 5) * 320, 320, 320, -160, -304, 320, 320);
          };
          if (pose === 16) {
            // The spoon changes, but the leaves and sunglasses must stay registered.
            ctx.beginPath();
            ctx.rect(-160, -304, 320, 142);
            ctx.save();
            ctx.clip();
            paint(1);
            ctx.restore();
            ctx.beginPath();
            ctx.rect(-160, -162, 320, 178);
            ctx.clip();
          }
          paint(pose);
          ctx.restore();
          if (walking) frame = requestAnimationFrame(tick);
          else if (!reduced && ['eat', 'wait_stove', 'return', 'idle', 'collect_clover'].includes(action)) {
            timer = window.setTimeout(() => {
              frame = requestAnimationFrame(tick);
            }, 62);
          }
        };
        tick(start);
      })
      .catch(() => {
        if (!stopped) setFallback(true);
      });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [space, x, y, width, action, shadow, active]);
  return { canvas, moving, fallback, active };
}
