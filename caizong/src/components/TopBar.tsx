// 顶栏：
// - 首页场景态：透明悬浮，左上羊皮纸资源条（点条直接收尘，点黄色 + 进背包兑换），右上 3 枚白边木牌（手账 / 菜单 / 主程序）。
// - 子页面态：手绘木质极简返回条（← 回庭院/小屋 + 短标题 + 精简余额），无底栏干扰。
import { advanceDustJar } from '../game/logic';
import { useGame } from '../game/store';
import { useScene } from '../game/sceneState';
import { useSocial } from '../features/social/store';
import { useNow } from '../hooks/useNow';
import { useFeatureSheets } from './FeatureSheetHost';
import { BookIcon, GearIcon, HomeIcon } from './Icons';
import type { TabKey } from './BottomNav';
import '../styles/scene.css';

interface Props {
  tab: TabKey;
  onBackHome: () => void;
  onBackMain: () => void;
  onOpenMenu: () => void;
  onOpenExchange: () => void;
  notify: (msg: string) => void;
}

const TAB_TITLE: Record<Exclude<TabKey, 'home'>, string> = {
  garden: '菜园',
  trip: '出行',
  album: '旅行相册',
  bag: '背包',
};

export function TopBar({
  tab,
  onBackHome,
  onBackMain,
  onOpenMenu,
  onOpenExchange,
  notify,
}: Props) {
  const now = useNow();
  const dust = useGame((s) => s.dust);
  const fragments = useGame((s) => s.fragments);
  const dustJar = useGame((s) => s.dustJar);
  const timeScale = useGame((s) => s.timeScale);
  const mailbox = useGame((s) => s.mailbox);
  const collectDust = useGame((s) => s.collectDust);
  const scene = useScene((s) => s.scene);
  const openHub = useFeatureSheets((s) => s.open);
  const unreadVisits = useSocial((s) => s.unreadVisits);
  const unreadSocialMail = useSocial((s) => s.unreadMail);

  const jarAmount = Math.floor(advanceDustJar(dustJar, now, timeScale).amount);
  const unreadMail = mailbox.filter((m) => !m.read).length;
  const hubHasDot = unreadVisits + unreadSocialMail > 0;
  const menuHasDot = unreadMail > 0;

  const handleCollect = () => {
    const got = collectDust();
    if (got > 0) notify(`+${got} 尘`);
    else onOpenExchange();
  };

  if (tab !== 'home') {
    return (
      <header className="subpage-topbar">
        <button type="button" className="wood-back-btn" onClick={onBackHome} aria-label="返回场景">
          <span className="wood-back-arrow" aria-hidden="true">‹</span>
          <span>{scene === 'yard' ? '庭院' : '小屋'}</span>
        </button>
        <h1 className="subpage-title">{TAB_TITLE[tab]}</h1>
        <div className="scene-topbar-resources is-compact">
          <span className="scene-res-pill" title="坊巷尘" aria-label={`坊巷尘 ${Math.floor(dust)}`}>
            <img className="scene-res-icon" src="assets/caizong-v1/ui/small_coin.webp" alt="" draggable={false} />
            <b>{Math.floor(dust)}</b>
          </span>
          <span className="scene-res-pill" title="碎片">
            <img className="scene-res-icon" src="assets/caizong-v1/ui/small_fragment.webp" alt="" draggable={false} />
            <b>{Math.floor(fragments)}</b>
          </span>
        </div>
      </header>
    );
  }

  return (
    <header className="hud-topbar">
      <div className="hud-currency-wrap">
        <button
          type="button"
          className={`hud-currency-bar scene-topbar-resources${jarAmount > 0 ? ' has-jar' : ''}`}
          onClick={handleCollect}
          aria-label={jarAmount > 0 ? `收取 ${jarAmount} 尘` : `坊巷尘 ${Math.floor(dust)}`}
        >
          <span className="scene-res-pill">
            <img className="scene-res-icon" src="assets/caizong-v1/ui/small_coin.webp" alt="" draggable={false} />
            <b>{Math.floor(dust)}</b>
          </span>
          <span className="hud-frag-chip" title="碎片">
            <img className="scene-res-icon" src="assets/caizong-v1/ui/small_fragment.webp" alt="" draggable={false} />
            <span>{Math.floor(fragments)}</span>
          </span>
          {jarAmount > 0 && (
            <span className="hud-jar-gain" aria-hidden="true">+{jarAmount}</span>
          )}
        </button>
        <button
          type="button"
          className="hud-plus-btn"
          onClick={onOpenExchange}
          aria-label="兑换坊巷尘与碎片"
        >
          <img src="assets/caizong-v1/ui/topbar_btn_plus.webp" alt="" draggable={false} />
        </button>
      </div>

      <div className="hud-top-actions">
        <button
          type="button"
          className="wood-tile-btn"
          onClick={() => openHub('hub')}
          aria-label="手账"
        >
          <span className="wood-tile-svg"><BookIcon size={22} /></span>
          <span className="wood-tile-label">手账</span>
          {hubHasDot && <span className="wood-red-dot" aria-hidden="true" />}
        </button>

        <button
          type="button"
          className="wood-tile-btn"
          onClick={onOpenMenu}
          aria-label="菜单"
        >
          <span className="wood-tile-svg"><GearIcon size={22} /></span>
          <span className="wood-tile-label">菜单</span>
          {menuHasDot && <span className="wood-red-dot" aria-hidden="true" />}
        </button>

        <button
          type="button"
          className="wood-tile-btn"
          onClick={onBackMain}
          aria-label="返回 FZ Poket 主页面"
        >
          <span className="wood-tile-svg"><HomeIcon size={22} /></span>
          <span className="wood-tile-label">主程序</span>
        </button>
      </div>
    </header>
  );
}
