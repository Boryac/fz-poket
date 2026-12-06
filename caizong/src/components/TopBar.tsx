// 顶栏：裁剪自 ui_sheet_topbar（尘条/加号/图鉴/菜单/设置 + 三个状态图标）。
// 语义保持旧 TopBar：返回主程序、尘、碎片、成就、在线、设置；文案为 DOM 真实文字。
import { useGame } from '../game/store';
import { useOnline } from '../game/online';
import '../styles/scene.css';

interface Props {
  onBack: () => void;
  onSettings: () => void;
  onOnline: () => void;
  onAchievements: () => void;
}

export function TopBar({ onBack, onSettings, onOnline, onAchievements }: Props) {
  const dust = useGame((s) => s.dust);
  const fragments = useGame((s) => s.fragments);
  const unlocked = useGame((s) => s.achievements.length);
  const online = useOnline((s) => s.status === 'online');
  const connecting = useOnline((s) => s.status === 'connecting');

  return (
    <header className="scene-topbar">
      <button className="scene-topbar-btn" onClick={onBack} aria-label="返回 FZ Poket 主页面">
        <img className="scene-topbar-img" src="assets/caizong-v1/ui/topbar_btn_menu.webp" alt="" draggable={false} />
        <span className="scene-topbar-label">主程序</span>
      </button>

      <div className="scene-topbar-resources">
        <span className="scene-res-pill" title="坊巷尘" aria-label={`坊巷尘 ${Math.floor(dust)}`}>
          <img className="scene-res-icon" src="assets/caizong-v1/ui/small_coin.webp" alt="" draggable={false} />
          <b>{Math.floor(dust)}</b>
        </span>
        <span className="scene-res-pill" title="碎片">
          <img className="scene-res-icon" src="assets/caizong-v1/ui/small_fragment.webp" alt="" draggable={false} />
          <b>{Math.floor(fragments)}</b>
        </span>
      </div>

      <div className="scene-topbar-actions">
        <button className="scene-topbar-btn" onClick={onAchievements} aria-label={`成就，已解锁 ${unlocked} 个`}>
          <img className="scene-topbar-img" src="assets/caizong-v1/ui/topbar_btn_album.webp" alt="" draggable={false} />
          <span className="scene-topbar-label">成就</span>
        </button>
        <button
          className={`scene-topbar-btn ${online ? 'is-online' : ''} ${connecting ? 'is-connecting' : ''}`}
          onClick={onOnline}
          aria-label={online ? '在线小院' : '在线状态'}
        >
          <img className="scene-topbar-img" src={online ? 'assets/caizong-v1/ui/topbar_icon_tv.webp' : 'assets/caizong-v1/ui/topbar_icon_checkin.webp'} alt="" draggable={false} />
          <span className="scene-topbar-label">{online ? '在线' : '离线'}</span>
        </button>
        <button className="scene-topbar-btn" onClick={onSettings} aria-label="设置">
          <img className="scene-topbar-img" src="assets/caizong-v1/ui/topbar_btn_settings.webp" alt="" draggable={false} />
          <span className="scene-topbar-label">设置</span>
        </button>
      </div>
    </header>
  );
}
