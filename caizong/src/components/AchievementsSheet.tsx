import { ACHIEVEMENTS } from '../game/data';
import { useGame } from '../game/store';
import { Sheet } from './Sheet';
import { Slot } from './Slot';
import { DustIcon, FragmentIcon, TrophyIcon } from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  notify: (msg: string) => void;
}

const GROUPS: Array<'旅行' | '收藏' | '菜园' | '家' | '在线'> = ['旅行', '收藏', '菜园', '家', '在线'];

export function AchievementsSheet({ open, onClose, notify }: Props) {
  const achievements = useGame((s) => s.achievements);
  const total = ACHIEVEMENTS.length;
  const owned = achievements.length;
  const pct = total > 0 ? Math.min(100, (owned / total) * 100) : 0;

  return (
    <Sheet open={open} onClose={onClose} title="成就" wide>
      <div className="achievement-progress">
        <TrophyIcon size={20} />
        <b>{owned} / {total}</b>
        <div className="achievement-bar"><span style={{ width: `${pct}%` }} /></div>
      </div>
      <Slot name="achievements" notify={notify} />
      {GROUPS.map((group) => {
        const list = ACHIEVEMENTS.filter((a) => a.group === group);
        if (list.length === 0) return null;
        return (
          <section className="achievement-group" key={group}>
            <h4>{group}</h4>
            <div className="achievement-list">
              {list.map((a) => {
                const unlocked = achievements.includes(a.id);
                return (
                  <div className={`achievement-row ${unlocked ? 'unlocked' : ''}`} key={a.id}>
                    <span className="achievement-icon"><TrophyIcon size={17} /></span>
                    <span className="achievement-main">
                      <b>{a.name}</b>
                      <small>{a.desc}</small>
                    </span>
                    <span className="achievement-reward">
                      {a.rewardDust > 0 && <em><DustIcon size={13} />{a.rewardDust}</em>}
                      {a.rewardFragments > 0 && <em><FragmentIcon size={13} />{a.rewardFragments}</em>}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </Sheet>
  );
}
