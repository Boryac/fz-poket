// 手绘风线性图标：统一 24×24、圆头描边，配水彩纸张 UI。
import type { CSSProperties } from 'react';

interface IconProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

function Svg({ size = 24, className, style, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function HomeIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 11.2 12 4l8 7.2" />
      <path d="M6 9.8V19a1 1 0 0 0 1 1h3.4v-4.6h3.2V20H17a1 1 0 0 0 1-1V9.8" />
      <path d="M9.5 5.2h5" />
    </Svg>
  );
}

export function PawIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <ellipse cx="7" cy="9" rx="1.8" ry="2.2" />
      <ellipse cx="12" cy="6.6" rx="1.8" ry="2.2" />
      <ellipse cx="17" cy="9" rx="1.8" ry="2.2" />
      <path d="M12 11.2c2.6 0 4.6 2 4.6 4.2 0 1.9-1.5 3.1-3.2 2.7-.9-.2-1.9-.2-2.8 0-1.7.4-3.2-.8-3.2-2.7 0-2.2 2-4.2 4.6-4.2Z" />
    </Svg>
  );
}

export function BookIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H11v16H6.5A1.5 1.5 0 0 1 5 18.5v-13Z" />
      <path d="M19 5.5A1.5 1.5 0 0 0 17.5 4H13v16h4.5a1.5 1.5 0 0 0 1.5-1.5v-13Z" />
      <path d="M7.6 8h1.8M7.6 11h1.8M14.6 8h1.8M14.6 11h1.8" />
    </Svg>
  );
}

export function BagIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5.5 9.5h13l.8 9a1.6 1.6 0 0 1-1.6 1.7H6.3a1.6 1.6 0 0 1-1.6-1.7l.8-9Z" />
      <path d="M9 9V7a3 3 0 0 1 6 0v2" />
      <path d="M9.5 13.5h5" />
    </Svg>
  );
}

export function DustIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8 9.5h8l-.8 9a1.4 1.4 0 0 1-1.4 1.3H10.2a1.4 1.4 0 0 1-1.4-1.3L8 9.5Z" />
      <path d="M7 6.2h10v3.3H7z" />
      <path d="M10 12.5c.8-.7 1.6-.7 2.4 0s1.6.7 2.4 0" />
    </Svg>
  );
}

export function FragmentIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 3.5 15 8l4.2.8-2.4 4 .8 4.4-4.3-1.6-3.6 2.6-.6-4.5-3.6-2.4L8.6 9 9 4.4l3 2.1Z" />
    </Svg>
  );
}

export function FoodIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6 13c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6c0 .8-.2 1.5-.6 2.1H6.6A4.3 4.3 0 0 1 6 13Z" />
      <path d="M5.5 17.8h13" />
      <path d="M9.2 9.2C9.6 7.4 10.7 6 12 6" />
    </Svg>
  );
}

export function UmbrellaIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4.5 11a7.5 7.5 0 0 1 15 0c-1.2-1-2.5-1.5-3.7-1.5-1.3 0-2.5.5-3.8 1.5-1.2-1-2.5-1.5-3.7-1.5-1.3 0-2.6.5-3.8 1.5Z" />
      <path d="M12 11v6.5a2 2 0 0 0 4 0" />
    </Svg>
  );
}

export function MapIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="m4.5 6.5 5-2 5 2 5-2v13l-5 2-5-2-5 2v-13Z" />
      <path d="M9.5 4.5v13M14.5 6.5v13" />
    </Svg>
  );
}

export function TeacupIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5.5 9h11v4.2c0 2.6-2.2 4.8-4.8 4.8h-1.4a4.8 4.8 0 0 1-4.8-4.8V9Z" />
      <path d="M16.5 10h1.3a2.2 2.2 0 0 1 0 4.4h-1.3" />
      <path d="M8 5.5c0-1 1-1.2 1-2.2M11.5 5.5c0-1 1-1.2 1-2.2" />
      <path d="M5 20h12" />
    </Svg>
  );
}

export function SealIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9 4h6v6H9z" />
      <path d="M7.5 10h9l1 5.5h-11L7.5 10Z" />
      <path d="M5.5 18.5h13V21h-13z" />
      <path d="M10.5 13.5h3" />
    </Svg>
  );
}

export function GearIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="2.8" />
      <path d="M12 3.8v2M12 18.2v2M20.2 12h-2M5.8 12h-2M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4M17.8 17.8l-1.4-1.4M7.6 7.6 6.2 6.2" />
    </Svg>
  );
}

export function LockIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="6.5" y="10.5" width="11" height="8.5" rx="2" />
      <path d="M9 10.5V8a3 3 0 0 1 6 0v2.5" />
      <path d="M12 14v2" />
    </Svg>
  );
}

export function ArrowRightIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5 12h13M13.5 6.5 19 12l-5.5 5.5" />
    </Svg>
  );
}

export function CloseIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Svg>
  );
}

export function CheckIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function LeafIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14Z" />
      <path d="M5 19c3-4 6.5-7.5 10.5-10" />
    </Svg>
  );
}

export function InfoIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <path d="M12 8.2h.01" />
    </Svg>
  );
}

export function SproutIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 21v-7" />
      <path d="M12 14c-4 0-6-2-6-5 3.5 0 6 1.8 6 5Z" />
      <path d="M12 14c4 0 6-2 6-5-3.5 0-6 1.8-6 5Z" />
    </Svg>
  );
}

export function CarrotIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9 9c2-1.5 4.5-1.5 6.5 0L10 21l-1-12Z" />
      <path d="M9 9c0-2.5 1.2-4.5 3-6 1.8 1.5 3 3.5 3 6" />
      <path d="M10.5 13.5h2" />
    </Svg>
  );
}

export function PumpkinIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6.5 11c0-1.3 1-2.3 2.3-2.3h6.4c1.3 0 2.3 1 2.3 2.3v4.2c0 2.4-2 4.3-4.4 4.3h-2.2a4.4 4.4 0 0 1-4.4-4.3V11Z" />
      <path d="M12 8.7V6" />
      <path d="M12 9c.8-1.5 2-2.3 3.5-2.5" />
      <path d="M9.5 9.6c-.8 1.4-1 2.9-1 4.4M14.5 9.6c.8 1.4 1 2.9 1 4.4" />
    </Svg>
  );
}

export function TeaTableIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 10h16" />
      <path d="M6 10v8M18 10v8M7 20h3M14 20h3" />
      <path d="M10 7.5c0-1.5 1-2.5 2-2.5s2 1 2 2.5" />
      <path d="M9 7.5h6" />
    </Svg>
  );
}

export function ChairIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M7 4v8h8V4" />
      <path d="M5 12h12l1 4H4l1-4Z" />
      <path d="M6 16 5 20M17 16l1 4M4 20c2 1.5 4 1.5 6 0s4-1.5 6 0 3 1 4 0" />
    </Svg>
  );
}

export function BookshelfIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5" y="4" width="14" height="16" rx="1.5" />
      <path d="M5 10h14M5 15h14" />
      <path d="M8 4v6M11 4v6M14 4v6M9 10v5M13 10v5M16 10v5M8 15v5M12 15v5" />
    </Svg>
  );
}

export function CatBedIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 13c0-1 .8-1.8 1.8-1.8h12.4c1 0 1.8.8 1.8 1.8v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4Z" />
      <path d="M6 11.2C6 8.5 8.7 6.5 12 6.5s6 2 6 4.7" />
      <path d="M8 19v1.5M16 19v1.5" />
    </Svg>
  );
}

export function LanternIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9 4h6M12 4v2" />
      <path d="M8 7h8l-1 9H9L8 7Z" />
      <path d="M10 16v2h4v-2M12 18v3" />
      <path d="M12 10v3" />
    </Svg>
  );
}

export function HeartIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9Z" />
    </Svg>
  );
}

export function GiftIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="4" y="10" width="16" height="10" rx="1.5" />
      <path d="M3 7h18v3H3zM12 7v13" />
      <path d="M12 7c-3 0-4.5-1-4.5-2.5S9 2.5 10 3.5 12 7 12 7Zm0 0c3 0 4.5-1 4.5-2.5S15 2.5 14 3.5 12 7 12 7Z" />
    </Svg>
  );
}

export function TrophyIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8 4h8v4a4 4 0 0 1-8 0V4Z" />
      <path d="M8 5H5v2a3 3 0 0 0 3 3M16 5h3v2a3 3 0 0 1-3 3" />
      <path d="M12 12v4M9 20h6M10 16h4l1 4H9l1-4Z" />
    </Svg>
  );
}

export function CloudIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M7 18a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 8.6 4.2 4.2 0 0 1 18 18H7Z" />
      <path d="M9 21h6" />
    </Svg>
  );
}

export function CloudOffIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M7 18a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 8.6 4.2 4.2 0 0 1 18 18H7Z" />
      <path d="m4 4 16 16" />
    </Svg>
  );
}

export function CloverIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 12C9.5 9.5 6 9 6 6.2A2.8 2.8 0 0 1 10.8 4.5L12 6.5l1.2-2A2.8 2.8 0 0 1 18 6.2C18 9 14.5 9.5 12 12Z" />
      <path d="M12 12c2.5 2.5 6 3 6 5.8a2.8 2.8 0 0 1-4.8 1.7L12 17.5l-1.2 2A2.8 2.8 0 0 1 6 17.8c0-2.8 3.5-3.3 6-5.8Z" />
      <path d="M12 12v7" />
    </Svg>
  );
}

export function MailIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3.5 6.5 8.5 6 8.5-6" />
    </Svg>
  );
}

export function TicketIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 8a2 2 0 0 0 2-2h12a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H6a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4V8Z" />
      <path d="M13 6v2m0 3v2m0 3v2" />
    </Svg>
  );
}

export function SunIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10 1.4 1.4m0-12.8-1.4 1.4m-10 10-1.4 1.4" />
    </Svg>
  );
}

export function RainIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M7 15a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 5.6 4.2 4.2 0 0 1 18 15H7Z" />
      <path d="M8 18v2m4-2v3m4-3v2" />
    </Svg>
  );
}

export function FogIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 9h16M6 13h12M4 17h16" />
    </Svg>
  );
}

export function WindIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5" />
    </Svg>
  );
}

export function CloudSunIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8 6a3.5 3.5 0 0 1 6.6-1.5M5 4l1 1m9-2-1 1" />
      <path d="M7 18a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 8.6 4.2 4.2 0 0 1 18 18H7Z" />
    </Svg>
  );
}

export function PassportStampIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <circle cx="12" cy="10" r="3" />
      <path d="M8.5 16.5h7M8.5 19h4" />
    </Svg>
  );
}

export function MoodIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
    </Svg>
  );
}

export function ReceiptIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21V3Z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </Svg>
  );
}

export function StarIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6L12 16.8 6.6 19.6l1.1-6L3.2 9.4l6.1-.8L12 3Z" />
    </Svg>
  );
}

export function CalendarIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4m8-4v4" />
    </Svg>
  );
}

export function PinIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6Z" />
      <path d="M12 15v6" />
    </Svg>
  );
}

export function UsersIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20a6 6 0 0 1 12 0M16 5a3.5 3.5 0 0 1 0 7m1 3a6 6 0 0 1 4 5" />
    </Svg>
  );
}
