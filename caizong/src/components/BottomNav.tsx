import { BagIcon, BookIcon, HomeIcon, PawIcon, SproutIcon } from './Icons';

export type TabKey = 'home' | 'garden' | 'trip' | 'album' | 'bag';

const TABS: { key: TabKey; label: string; icon: typeof HomeIcon }[] = [
  { key: 'home', label: '店铺', icon: HomeIcon },
  { key: 'garden', label: '菜园', icon: SproutIcon },
  { key: 'trip', label: '出行', icon: PawIcon },
  { key: 'album', label: '图鉴', icon: BookIcon },
  { key: 'bag', label: '背包', icon: BagIcon },
];

export function BottomNav({ tab, onChange }: { tab: TabKey; onChange: (t: TabKey) => void }) {
  return (
    <nav className="bottom-nav">
      {TABS.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          className={`nav-item ${tab === key ? 'active' : ''}`}
          onClick={() => onChange(key)}
          aria-current={tab === key}
        >
          <Icon size={22} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
