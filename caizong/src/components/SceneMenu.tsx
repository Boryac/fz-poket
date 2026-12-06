// 右侧菜单：竖屏右侧竖列 / 横屏底部横条，5 按钮 × 3 状态，裁剪自 ui_sheet_menu。
// 文案是 DOM 真实文字；按钮图只承载形状。
import { useGame } from '../game/store';
import { useScene, type SceneName } from '../game/sceneState';
import { useFeatureSheets } from './FeatureSheetHost';
import '../styles/scene.css';

const BUTTONS: { id: string; label: string; sheet: string; hubOrSheet: string }[] = [
  { id: 'activity', label: '活动', sheet: 'menu_activity_', hubOrSheet: 'hub' },
  { id: 'lottery', label: '福签', sheet: 'menu_gacha_', hubOrSheet: 'lottery' },
  { id: 'kitchen', label: '小灶', sheet: 'menu_shop_', hubOrSheet: 'hub' },
  { id: 'build', label: '建设', sheet: 'menu_home_', hubOrSheet: 'hub' },
  { id: 'house', label: '小屋', sheet: 'menu_diary_', hubOrSheet: 'hub' },
];

interface Props {
  notify: (msg: string) => void;
  onOpenBuild: () => void;
}

function stateSuffix(active: boolean, disabled: boolean): 'normal' | 'pressed' | 'disabled' {
  if (disabled) return 'disabled';
  return active ? 'pressed' : 'normal';
}

export function SceneMenu({ notify: _notify, onOpenBuild }: Props) {
  const scene = useScene((s) => s.scene) as SceneName;
  const build = useGame((s) => s.build);
  const shopLevel = useGame((s) => s.shopLevel);
  const open = useFeatureSheets((s) => s.open);
  const setScene = useScene((s) => s.setScene);

  const buildDisabled = shopLevel >= 3 && build >= 200;

  return (
    <nav className={`scene-menu scene-menu-${scene}`} aria-label="场景菜单">
      {BUTTONS.map((b) => {
        const active = b.id === 'build' && buildDisabled;
        const pressed = b.id === 'house' && scene === 'indoor';
        const suffix = stateSuffix(pressed, active);
        return (
          <button
            key={b.id}
            className={`scene-menu-btn ${b.id === 'house' ? 'is-scene-toggle' : ''}`}
            onClick={() => {
              if (b.id === 'house') {
                setScene(scene === 'yard' ? 'indoor' : 'yard');
                return;
              }
              if (b.id === 'build') {
                onOpenBuild();
                return;
              }
              open(b.hubOrSheet);
            }}
            aria-label={b.label}
          >
            <img
              className="scene-menu-img"
              src={`assets/caizong-v1/ui/${b.sheet}${suffix}.webp`}
              alt=""
              draggable={false}
            />
            <span className="scene-menu-label">{b.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
