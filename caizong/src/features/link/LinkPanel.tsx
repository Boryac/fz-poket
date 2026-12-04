// 首页联动入口：显示主程序账号与今日同步状态，详细操作在 LinkSheet。
import { useGame } from '../../game/store';
import { useOnline } from '../../game/online';
import { useLink } from '../../game/link';
import { HomeIcon } from '../../components/Icons';
import type { SlotProps } from '../slots';

export function LinkPanel({ openSheet }: SlotProps) {
  const link = useOnline((s) => s.link);
  const snapshot = useLink((s) => s.snapshot);
  const dailyToday = useGame((s) => s.link?.dailyDate === new Date().toLocaleDateString('en-CA'));
  if (!link) return null;
  const main = snapshot?.main;
  const text = main
    ? `主程序图鉴 ${main.uniqueCards} 张 · 今日停留${main.checkinsToday ? '已记录' : '未记录'}`
    : link
      ? '已绑定主程序 · 等待同步'
      : '尚未绑定主程序';
  return (
    <section className={`cz-link-panel ${link ? 'is-linked' : ''}`}>
      <span className="cz-link-panel-icon"><HomeIcon size={20} /></span>
      <div className="cz-link-panel-copy">
        <b>FZ Poket · {link ? (link.mainName || '主程序账号') : '主程序联动'}</b>
        <small>{text}{dailyToday ? ' · 今日奖励已领' : ''}</small>
      </div>
      <button className="btn tiny" onClick={() => openSheet('link')}>查看</button>
    </section>
  );
}