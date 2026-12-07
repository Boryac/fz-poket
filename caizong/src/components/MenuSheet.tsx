// 系统菜单弹层：收纳低频系统入口（信箱 / 布置 / 建设 / 成就 / 小院 / 设置），2×3 手绘木牌格。
import { ACHIEVEMENTS } from '../game/data';
import { useGame } from '../game/store';
import { useOnline } from '../game/online';
import { Sheet } from './Sheet';
import {
  CloudIcon,
  GearIcon,
  HomeIcon,
  MailIcon,
  TeaTableIcon,
  TrophyIcon,
} from './Icons';

interface Props {
  open: boolean;
  onClose: () => void;
  onOpenMail: () => void;
  onOpenFurniture: () => void;
  onOpenBuild: () => void;
  onOpenAchievements: () => void;
  onOpenOnline: () => void;
  onOpenSettings: () => void;
}

export function MenuSheet({
  open,
  onClose,
  onOpenMail,
  onOpenFurniture,
  onOpenBuild,
  onOpenAchievements,
  onOpenOnline,
  onOpenSettings,
}: Props) {
  const mailbox = useGame((s) => s.mailbox);
  const furniture = useGame((s) => s.furniture);
  const shopLevel = useGame((s) => s.shopLevel);
  const achievements = useGame((s) => s.achievements);
  const online = useOnline((s) => s.status === 'online');

  const unreadMail = mailbox.filter((m) => !m.read).length;

  const pick = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <Sheet open={open} onClose={onClose} title="菜单">
      <div className="menu-wood-grid">
        <button type="button" className="menu-wood-card" onClick={() => pick(onOpenMail)}>
          <span className="menu-wood-icon"><MailIcon size={24} /></span>
          <b>信箱</b>
          {unreadMail > 0 && <span className="menu-wood-badge is-alert">{unreadMail}</span>}
        </button>

        <button type="button" className="menu-wood-card" onClick={() => pick(onOpenFurniture)}>
          <span className="menu-wood-icon"><TeaTableIcon size={24} /></span>
          <b>布置</b>
          <span className="menu-wood-badge">{furniture.placed.length}/3</span>
        </button>

        <button type="button" className="menu-wood-card" onClick={() => pick(onOpenBuild)}>
          <span className="menu-wood-icon"><HomeIcon size={24} /></span>
          <b>建设</b>
          <span className="menu-wood-badge">Lv.{shopLevel}</span>
        </button>

        <button type="button" className="menu-wood-card" onClick={() => pick(onOpenAchievements)}>
          <span className="menu-wood-icon"><TrophyIcon size={24} /></span>
          <b>成就</b>
          <span className="menu-wood-badge">{achievements.length}/{ACHIEVEMENTS.length}</span>
        </button>

        <button type="button" className="menu-wood-card" onClick={() => pick(onOpenOnline)}>
          <span className="menu-wood-icon"><CloudIcon size={24} /></span>
          <b>小院</b>
          <span className={`menu-wood-dot ${online ? 'online' : ''}`} aria-hidden="true" />
        </button>

        <button type="button" className="menu-wood-card" onClick={() => pick(onOpenSettings)}>
          <span className="menu-wood-icon"><GearIcon size={24} /></span>
          <b>设置</b>
        </button>
      </div>
    </Sheet>
  );
}
