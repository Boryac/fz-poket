// 成就 Sheet 内的称号插槽：已解锁数 + 「管理称号」入口。
import { useGame } from '../../game/store';
import { TITLES } from './data';

export function TitlesPanel({ openSheet }: { notify: (msg: string) => void; openSheet: (id: string) => void }) {
  const unlocked = useGame((s) => s.title?.unlocked ?? []);
  const count = unlocked.length;

  return (
    <section className="cz-titles-panel">
      <div className="cz-titles-panel-head">
        <b>称号 {count} / {TITLES.length}</b>
        <button className="cz-titles-manage" onClick={() => openSheet('titles')}>
          管理称号
        </button>
      </div>
    </section>
  );
}
