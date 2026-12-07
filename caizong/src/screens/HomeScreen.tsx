// 首页场景：全出血庭院/小屋 + 活灵活现的菜总 + 四角悬浮木牌 HUD（参考图布局）。
import { useEffect, useState } from 'react';
import { FRIENDS } from '../game/data';
import { formatRemaining, tripRemainingMs } from '../game/logic';
import { spotForHotspot } from '../game/caizongBehavior';
import { useGame } from '../game/store';
import { useNow } from '../hooks/useNow';
import { useScene } from '../game/sceneState';
import type { HotspotKind } from '../game/sceneCoords';
import { CaizongCharacter } from '../components/CaizongCharacter';
import { SceneStage } from '../components/SceneStage';
import { Slot } from '../components/Slot';
import { VisitorSheet } from '../components/VisitorSheet';
import { BagIcon, BookIcon, HomeIcon, PawIcon, SproutIcon } from '../components/Icons';
import type { TabKey } from '../components/BottomNav';
import '../styles/scene.css';

interface Props {
  onNavigate: (tab: TabKey) => void;
  onOpenMail: () => void;
  onOpenReturn: () => void;
  notify: (msg: string) => void;
}

export function HomeScreen({ onNavigate, onOpenMail, onOpenReturn, notify }: Props) {
  const now = useNow();
  const trip = useGame((s) => s.trip);
  const timeScale = useGame((s) => s.timeScale);
  const visitor = useGame((s) => s.visitor);

  const scene = useScene((s) => s.scene);
  const setScene = useScene((s) => s.setScene);
  const applySpot = useScene((s) => s.applySpot);
  const [visitorOpen, setVisitorOpen] = useState(false);

  useEffect(() => {
    if (!visitor) setVisitorOpen(false);
  }, [visitor]);

  const remaining = trip ? tripRemainingMs(trip, now, timeScale) : 0;
  const isAway = !!trip && remaining > 0;
  const ready = !!trip && remaining <= 0;

  const toggleScene = () => {
    setScene(scene === 'yard' ? 'indoor' : 'yard');
  };

  const onHotspot = (kind: HotspotKind) => {
    if (kind === 'door') {
      toggleScene();
      return;
    }
    if (kind === 'mailbox') {
      onOpenMail();
      return;
    }
    if (kind === 'garden' || kind === 'pond') {
      onNavigate('garden');
      return;
    }
    if (!isAway && !ready) {
      const spot = spotForHotspot(scene, kind);
      if (spot) {
        applySpot(spot);
        return;
      }
    }
    if (kind === 'stove') {
      onNavigate('garden');
    }
  };

  const ctaLabel = ready ? '回来啦' : isAway ? formatRemaining(remaining) : '准备';

  return (
    <div className="screen home-screen">
      <SceneStage onHotspot={onHotspot}>
        {(orientation) => (
          <>
            <CaizongCharacter
              orientation={orientation}
              onClaimReturn={onOpenReturn}
            />

            {visitor && scene === 'yard' && (
              <button
                type="button"
                className="visitor-spot"
                onClick={() => setVisitorOpen(true)}
                aria-label={`${FRIENDS[visitor.friendId].name}来串门`}
              >
                <img
                  src={FRIENDS[visitor.friendId].idle ?? FRIENDS[visitor.friendId].sprite}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
                <span className="visitor-bubble">
                  {FRIENDS[visitor.friendId].name}
                  {!visitor.greeted && <i className="visitor-dot" aria-hidden="true" />}
                </span>
              </button>
            )}

            {/* 室内石墙明信片挂框（仅室内展示，坐标落在石墙原有便签区） */}
            <Slot name="home" notify={notify} />
          </>
        )}
      </SceneStage>

      {/* 左下：木质横牌主按钮（1.A：庭院与小屋均常驻） */}
      <button
        type="button"
        className={`wood-cta-btn hud-corner-bl${ready ? ' is-ready' : ''}${isAway ? ' is-away' : ''}`}
        onClick={ready ? onOpenReturn : () => onNavigate('trip')}
        aria-label="出行"
      >
        <span className="wood-cta-icon" aria-hidden="true"><PawIcon size={18} /></span>
        <span>{ctaLabel}</span>
        {ready && <span className="wood-red-dot" aria-hidden="true" />}
      </button>

      {/* 右下：场景感知竖排木牌（庭院 4 格 / 小屋 2 格，严格对齐参考图） */}
      <nav className="hud-corner-br" aria-label="快捷入口">
        {scene === 'yard' ? (
          <>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('album')} aria-label="图鉴">
              <span className="wood-tile-svg"><BookIcon size={22} /></span>
              <span className="wood-tile-label">图鉴</span>
            </button>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('garden')} aria-label="菜园">
              <span className="wood-tile-svg"><SproutIcon size={22} /></span>
              <span className="wood-tile-label">菜园</span>
            </button>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('bag')} aria-label="背包">
              <span className="wood-tile-svg"><BagIcon size={22} /></span>
              <span className="wood-tile-label">背包</span>
            </button>
            <button type="button" className="wood-tile-btn is-scene-switch" onClick={toggleScene} aria-label="进入小屋">
              <span className="wood-tile-svg"><HomeIcon size={22} /></span>
              <span className="wood-tile-label">小屋</span>
            </button>
          </>
        ) : (
          <>
            <button type="button" className="wood-tile-btn" onClick={() => onNavigate('bag')} aria-label="背包">
              <span className="wood-tile-svg"><BagIcon size={22} /></span>
              <span className="wood-tile-label">背包</span>
            </button>
            <button type="button" className="wood-tile-btn is-scene-switch" onClick={toggleScene} aria-label="去庭院">
              <span className="wood-tile-svg"><SproutIcon size={22} /></span>
              <span className="wood-tile-label">庭院</span>
            </button>
          </>
        )}
      </nav>

      <VisitorSheet open={visitorOpen} onClose={() => setVisitorOpen(false)} notify={notify} />
    </div>
  );
}
