// 菜总心情 Sheet：心情条 + 最近变化说明 + 「摸摸头」（每游戏小时限一次，复用 mood.updatedAt）。
import { useState } from 'react';
import { useGame } from '../../game/store';
import { useNow } from '../../hooks/useNow';
import { registerSheet } from '../slots';
import {
  MOOD_BASE,
  MOOD_MAX,
  MOOD_MIN,
  advanceMood,
  canPetMood,
  moodDelta,
  moodLabel,
} from './logic';

interface SheetProps {
  notify: (msg: string) => void;
  close: () => void;
}

/** 最近变化记录：模块自己的 localStorage（不新增 SaveData 字段），最多留 5 条。 */
const LOG_KEY = 'cz-home-mood-log';
const MOOD_EVENTS: { label: string; delta: number }[] = [
  { label: '出门回来', delta: moodDelta('tripSettled') },
  { label: '喂了肚子', delta: moodDelta('feed') },
  { label: '摸摸头', delta: moodDelta('pet') },
  { label: '明信片墙挂满', delta: moodDelta('wallFull') },
];

function readLog(): { label: string; delta: number; at: number }[] {
  try {
    const raw = window.localStorage.getItem(LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { label: string; delta: number; at: number }[];
    return Array.isArray(parsed) ? parsed.filter((e) => e && typeof e.at === 'number') : [];
  } catch {
    return [];
  }
}

function appendLog(entry: { label: string; delta: number }): void {
  try {
    const next = [...readLog(), { ...entry, at: Date.now() }].slice(-5);
    window.localStorage.setItem(LOG_KEY, JSON.stringify(next));
  } catch {
    /* localStorage 不可用时只影响历史记录展示 */
  }
}

function clockOf(at: number): string {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function MoodSheet({ notify, close }: SheetProps) {
  const now = useNow();
  const timeScale = useGame((s) => s.timeScale);
  const mood = useGame((s) => s.mood) ?? { value: MOOD_BASE, updatedAt: now };
  const [tick, setTick] = useState(0);
  const advanced = advanceMood(mood, now, timeScale);
  const label = moodLabel(advanced.value);
  const petable = canPetMood(mood, now, timeScale);

  // 打开时记一条「看看心情」不算变化，只在发生动作后刷新历史。
  const log = readLog();

  const pet = () => {
    if (!petable) {
      notify('菜总还在回味刚才的摸摸，过一小时再来');
      return;
    }
    useGame.getState().transact((cur) => {
      const m = cur.mood ?? { value: MOOD_BASE, updatedAt: now };
      return {
        mood: {
          value: Math.min(MOOD_MAX, Math.max(MOOD_MIN, m.value + moodDelta('pet'))),
          updatedAt: now,
        },
      };
    });
    appendLog({ label: '摸摸头', delta: moodDelta('pet') });
    notify('菜总眯起眼睛，心情 +3');
    setTick((t) => t + 1);
  };

  return (
    <div className="cz-home-mood">
      <div className="cz-home-mood-head">
        <span className="cz-home-mood-label">{label}</span>
        <span className="cz-home-mood-score">{advanced.value} / 100</span>
      </div>

      <div className="cz-home-mood-bar" role="progressbar" aria-valuenow={advanced.value} aria-valuemin={MOOD_MIN} aria-valuemax={MOOD_MAX}>
        <span style={{ width: `${advanced.value}%` }} />
        <span className="cz-home-mood-base" title="基准线 60" />
      </div>

      <p className="cz-home-mood-note">
        {advanced.value < MOOD_BASE
          ? `比基准低 ${MOOD_BASE - advanced.value} 点，回家的路上会慢慢缓过来。`
          : advanced.value > MOOD_BASE
            ? `比基准高 ${advanced.value - MOOD_BASE} 点，今天的菜总格外精神。`
            : '正好在基准线上，不紧不慢。'}
      </p>

      <section className="cz-home-mood-recent">
        <h3>最近变化</h3>
        {log.length === 0 ? (
          <p className="cz-home-mood-empty">还没有记录，摸摸头、喂吃饭都会让心情往上走。</p>
        ) : (
          <ul>
            {log.map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <span className="cz-home-mood-event">{e.label}</span>
                <span className={`cz-home-mood-delta ${e.delta >= 0 ? 'up' : 'down'}`}>
                  {e.delta >= 0 ? `+${e.delta}` : e.delta}
                </span>
                <span className="cz-home-mood-time">{clockOf(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="cz-home-mood-actions">
        <button className="btn primary" onClick={pet} disabled={!petable}>
          摸摸头 +{moodDelta('pet')}
        </button>
        {!petable && <span className="cz-home-mood-cooldown">一小时后再来摸摸</span>}
        <button className="btn small" onClick={close}>合上</button>
      </div>

      <p className="cz-home-mood-scale" aria-hidden="true">
        {MOOD_EVENTS.map((e) => `${e.label} ${e.delta >= 0 ? '+' : ''}${e.delta}`).join(' · ')}
      </p>
      <span className="cz-home-tick" data-tick={tick} hidden />
    </div>
  );
}

registerSheet({ id: 'mood', title: '菜总心情', component: MoodSheet });
