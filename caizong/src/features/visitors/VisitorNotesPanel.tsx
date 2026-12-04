// 访客 Sheet 插槽：好感等级条 + 已发现口味笔记（不显示未喂过的偏好 / 未直白模式下隐藏 favorite）。
import { useGame } from '../../game/store';
import { FRIENDS, MEALS, isMealId } from '../../game/data';
import type { FeedId } from '../../game/types';
import { HeartIcon } from '../../components/Icons';
import { InfoTip } from '../../components/InfoTip';
import { affinityLevel } from './logic';
import './visitors.css';

function feedLabel(id: FeedId): string {
  if (isMealId(id)) return MEALS[id].name;
  if (id === 'tea') return '茉莉花茶';
  if (id === 'seal') return '寿山石印章';
  return id;
}

export function VisitorNotesPanel({ openSheet }: { notify: (msg: string) => void; openSheet: (id: string) => void }) {
  const visitor = useGame((s) => s.visitor);
  const affinity = useGame((s) => s.affinity);
  const tasteNotes = useGame((s) => s.tasteNotes);
  const clarity = useGame((s) => s.settings?.clarity ?? false);
  if (!visitor) return null;

  const friendId = visitor.friendId;
  const level = affinityLevel(affinity?.[friendId] ?? 0);
  const notes = tasteNotes?.[friendId] ?? {};
  // 直白模式：没喂过也直接显示 favorite；其余只显示喂过的（口味试错）
  const discovered: FeedId[] = clarity
    ? [FRIENDS[friendId].favorite]
    : Object.keys(notes) as FeedId[];

  return (
    <section className="cz-visitors-notes">
      <div className="cz-visitors-notes-head">
        <b>{FRIENDS[friendId].name} · 好感</b>
        <span className="cz-visitors-notes-level">{level} / 5</span>
      </div>
      <div className="cz-visitors-affinity" role="img" aria-label={`好感等级 ${level} 级，共 5 级`}>
        {Array.from({ length: 5 }, (_, i) => (
          <HeartIcon key={i} size={16} className={i < level ? 'cz-visitors-heart on' : 'cz-visitors-heart'} />
        ))}
      </div>
      <div className="cz-visitors-notes-discovered">
        {discovered.length === 0 ? (
          <small>喂过之后，口味笔记会留在这里。</small>
        ) : (
          discovered.map((id) => {
            const verdict = notes[id];
            return (
              <span key={id} className={`cz-visitors-taste ${verdict ?? 'unknown'}`}>
                {verdict === 'like' ? '爱吃' : verdict === 'dislike' ? '不爱吃' : '？'}
                <small>{feedLabel(id)}</small>
              </span>
            );
          })
        )}
      </div>
      <div className="cz-visitors-notes-foot">
        <button className="cz-visitors-notes-btn" onClick={() => openSheet('taste')}>
          口味笔记
        </button>
        <InfoTip
          text="喂到喜欢的 +2 好感，喂到不喜欢的会先走，好感 -1。喂过才知道它爱吃什么。"
          label="口味试错"
        />
      </div>
    </section>
  );
}
