import type { ShopItem } from '@/types';

/**
 * 商店全商品纯 SVG 矢量 Logo（零图片资源、任意分辨率锐利清晰）。
 */
export function ShopItemLogo({ item, size = 'md' }: { item: ShopItem; size?: 'md' | 'sm' }) {
  const boxClass =
    size === 'sm'
      ? 'h-6 w-6 shrink-0 rounded-[8px]'
      : 'h-12 w-12 shrink-0 rounded-[16px] lg:h-16 lg:w-16 lg:rounded-[20px]';

  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden border border-[var(--line-200)] bg-[var(--surface-50)] ${boxClass}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" className="h-full w-full" fill="none">
        {renderGlyph(item)}
      </svg>
    </span>
  );
}

function renderGlyph(item: ShopItem) {
  switch (item.id) {
    case 'lucky-charm':
      // 朱砂祈福锦囊御守 + 鎏金结绳 + 四芒福星
      return (
        <>
          <rect width="64" height="64" fill="#FAF6F0" />
          <path d="M32 10V17" stroke="#C9A227" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="32" cy="11" r="3" stroke="#C9A227" strokeWidth="2" fill="#FFFDF8" />
          <path
            d="M21 20C21 17.8 22.8 16 25 16H39C41.2 16 43 17.8 43 20L46 47C46.3 50 44 52.5 41 52.5H23C20 52.5 17.7 50 18 47L21 20Z"
            fill="#B03A2E"
          />
          <path d="M21 24H43" stroke="#C9A227" strokeWidth="2.2" />
          <path
            d="M32 29L34.4 35.6L41 38L34.4 40.4L32 47L29.6 40.4L23 38L29.6 35.6L32 29Z"
            fill="#FFF7D6"
          />
        </>
      );

    case 'treasure-charm':
      // 坊巷尘多面菱晶簇 + 青玉底座
      return (
        <>
          <rect width="64" height="64" fill="#F2F7F6" />
          <ellipse cx="32" cy="49" rx="16" ry="4.5" fill="#0E7C74" fillOpacity="0.16" />
          <path d="M32 12L44 27L32 46L20 27L32 12Z" fill="#C9A227" />
          <path d="M32 12L44 27H32V12Z" fill="#E3C45A" />
          <path d="M32 46L20 27H32V46Z" fill="#A68218" />
          <path d="M18 32L24 38L20 46L14 39L18 32Z" fill="#0E7C74" fillOpacity="0.85" />
          <path d="M46 32L50 39L44 46L40 38L46 32Z" fill="#0E7C74" fillOpacity="0.85" />
          <circle cx="48" cy="18" r="2.2" fill="#C9A227" />
        </>
      );

    case 'partner-rongrong':
      // 榕榕 · 历史：古榕树冠 + 卷轴
      return (
        <>
          <rect width="64" height="64" fill="#F1F6F5" />
          <circle cx="32" cy="25" r="14" fill="#0E7C74" fillOpacity="0.18" />
          <path
            d="M20 29C16 29 14 25 16 21C18 17 23 16 26 18C28 14 36 14 38 18C41 16 46 17 48 21C50 25 48 29 44 29H20Z"
            fill="#0E7C74"
          />
          <path d="M29 29V45M35 29V45M26 37L23 45M38 37L41 45" stroke="#1C1C1E" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="20" y="45" width="24" height="7" rx="3.5" fill="#E4E4E7" stroke="#1C1C1E" strokeWidth="1.8" />
        </>
      );

    case 'partner-xiaofang':
      // 小坊 · 人物：福州马鞍墙轮廓 + 朱砂方印
      return (
        <>
          <rect width="64" height="64" fill="#F5F5F7" />
          <path
            d="M14 48V28L23 20L32 25L41 20L50 28V48H14Z"
            fill="#FFFFFF"
            stroke="#0A0A0B"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M12 29L23 18L32 23L41 18L52 29" stroke="#0A0A0B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="26" y="33" width="12" height="15" rx="2" fill="#B03A2E" />
          <path d="M29 38H35M32 35V44" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        </>
      );

    case 'partner-xiangxiang':
      // 巷巷 · 地标：闽都古塔剪影
      return (
        <>
          <rect width="64" height="64" fill="#FAF7F0" />
          <path d="M32 10V15" stroke="#0A0A0B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M24 22L32 15L40 22H24Z" fill="#C9A227" stroke="#0A0A0B" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M21 32L25 25H39L43 32H21Z" fill="#E4E4E7" stroke="#0A0A0B" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M18 42L23 35H41L46 42H18Z" fill="#D4D4D8" stroke="#0A0A0B" strokeWidth="1.8" strokeLinejoin="round" />
          <rect x="22" y="42" width="20" height="9" rx="1.5" fill="#0A0A0B" />
          <path d="M29 51V45C29 43.3 35 43.3 35 45V51" fill="#FAF7F0" />
        </>
      );

    case 'partner-qiqi':
      // 漆漆 · 非遗：脱胎漆器宝瓶 + 金箔流云
      return (
        <>
          <rect width="64" height="64" fill="#F9F3F2" />
          <path d="M26 14H38L36 21C42 25 45 31 44 39C43 45 38 50 32 50C26 50 21 45 20 39C19 31 22 25 28 21L26 14Z" fill="#8C1D18" stroke="#0A0A0B" strokeWidth="2" />
          <path d="M25 14H39" stroke="#C9A227" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M25 33C28 30 34 36 39 32" stroke="#C9A227" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M26 40C30 38 35 42 38 39" stroke="#E2FBB0" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.8" />
        </>
      );

    case 'partner-yuwan':
      // 鱼丸 · 美食：青花瓷碗 + 鱼丸与热气
      return (
        <>
          <rect width="64" height="64" fill="#F3F6FA" />
          <path d="M24 19C23 16 26 14 25 11" stroke="#6B6B70" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M32 18C31 15 34 13 33 10" stroke="#6B6B70" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M40 19C39 16 42 14 41 11" stroke="#6B6B70" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="26" cy="30" r="6" fill="#FFFFFF" stroke="#0A0A0B" strokeWidth="1.8" />
          <circle cx="38" cy="30" r="6" fill="#FFFFFF" stroke="#0A0A0B" strokeWidth="1.8" />
          <circle cx="32" cy="26" r="5.5" fill="#FFFDF8" stroke="#0A0A0B" strokeWidth="1.8" />
          <path d="M15 32H49C49 42 41.5 49 32 49C22.5 49 15 42 15 32Z" fill="#0E7C74" stroke="#0A0A0B" strokeWidth="2" />
          <path d="M22 39H42" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.7" />
        </>
      );

    case 'partner-fufu':
      // 福福 · 民俗：民俗油纸伞/灯笼 + 祥云
      return (
        <>
          <rect width="64" height="64" fill="#F6F3FA" />
          <path d="M32 12V50" stroke="#0A0A0B" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M32 50C32 52 35 52 35 50" stroke="#0A0A0B" strokeWidth="2" strokeLinecap="round" />
          <path d="M14 33C17 20 47 20 50 33C44 30 38 30 32 33C26 30 20 30 14 33Z" fill="#7C5CBF" stroke="#0A0A0B" strokeWidth="2" strokeLinejoin="round" />
          <path d="M32 18V33M23 23L21 31M41 23L43 31" stroke="#FFFDF8" strokeWidth="1.4" strokeOpacity="0.75" />
          <circle cx="32" cy="15" r="2.4" fill="#C9A227" />
        </>
      );

    default:
      return (
        <>
          <rect width="64" height="64" fill="#F4F4F6" />
          <path d="M32 16L36 28L48 32L36 36L32 48L28 36L16 32L28 28L32 16Z" fill="#0A0A0B" />
        </>
      );
  }
}
