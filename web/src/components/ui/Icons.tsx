// Icons.tsx — 设计稿线性图标（24×24，1.6px stroke，currentColor）。
// 仅保留本稿实际用到的少量图标，避免引入图标库。

interface Props {
  className?: string;
  size?: number;
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

export function IconArrowLeft({ className, size = 20 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M15 5 8 12l7 7" />
    </svg>
  );
}

export function IconChevronDown({ className, size = 16 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function IconChevronUp({ className, size = 16 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="m6 15 6-6 6 6" />
    </svg>
  );
}

export function IconLocate({ className, size = 20 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    </svg>
  );
}

export function IconCopy({ className, size = 16 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
      <path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" />
    </svg>
  );
}

export function IconLogout({ className, size = 18 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M14.5 4.5H18a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-3.5" />
      <path d="M10 8l-4 4 4 4M6 12h10" />
    </svg>
  );
}

export function IconLock({ className, size = 16 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </svg>
  );
}

export function IconPack({ className, size = 22 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M5 8.5 12 4l7 4.5v11L12 24l-7-4.5v-11Z" transform="translate(0 -2)" />
      <path d="M5 8.5 12 13l7-4.5M12 13v9" />
    </svg>
  );
}

export function IconCheck({ className, size = 16 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="m5 12.5 4.2 4.2L19 7" />
    </svg>
  );
}

export function IconShare({ className, size = 18 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="18" cy="5.5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="18.5" r="2.5" />
      <path d="m8.3 10.8 7.4-4M8.3 13.2l7.4 4" />
    </svg>
  );
}

export function IconArrowRight({ className, size = 18 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 12h15M13 6l6 6-6 6" />
    </svg>
  );
}

export function IconClose({ className, size = 18 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function IconSwap({ className, size = 18 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M7 4v13m0 0-3.5-3.5M7 17l3.5-3.5M17 20V7m0 0 3.5 3.5M17 7l-3.5 3.5" />
    </svg>
  );
}

export function IconStar({ className, size = 12 }: Props) {
  return (
    <svg {...base(size)} className={className} fill="currentColor" stroke="none">
      <path d="m12 3 2.6 5.7 6.2.7-4.6 4.3 1.3 6.1L12 16.8 6.5 19.8l1.3-6.1L3.2 9.4l6.2-.7L12 3Z" />
    </svg>
  );
}

export function IconInfo({ className, size = 16 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10.5v6" />
      <circle cx="12" cy="7.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconWallet({ className, size = 20 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="3.5" y="6" width="17" height="13" rx="3" />
      <path d="M3.5 9.5h17M16.5 14h1.5" />
    </svg>
  );
}

export function IconMapPin({ className, size = 22 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 21s-6.5-5.4-6.5-10.2A6.5 6.5 0 0 1 12 4.3a6.5 6.5 0 0 1 6.5 6.5C18.5 15.6 12 21 12 21Z" />
      <circle cx="12" cy="10.7" r="2.3" />
    </svg>
  );
}

export function IconBag({ className, size = 22 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M6 8.5h12l-1 11.5H7L6 8.5Z" />
      <path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" />
    </svg>
  );
}

export function IconShield({ className, size = 26 }: Props) {
  return (
    <svg {...base(size)} className={className} strokeWidth={1.8}>
      <path d="M12 3.5 19 6v5.5c0 4.4-3 7.4-7 9-4-1.6-7-4.6-7-9V6l7-2.5Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function IconCards({ className, size = 22 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="7.5" y="3.5" width="9" height="17" rx="2" />
      <path d="M10.5 7h3M10.5 10h3" />
      <path d="M4.5 6v11.5a3 3 0 0 0 3 3" opacity="0.55" />
    </svg>
  );
}

export function IconUser({ className, size = 22 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.8 20.2c.9-3.4 3.7-5.2 7.2-5.2s6.3 1.8 7.2 5.2" />
    </svg>
  );
}

export function IconImage({ className, size = 18 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="9.5" r="1.6" />
      <path d="m4.5 17 4.7-4.7 3.3 3.3 3-3 4.5 4.4" />
    </svg>
  );
}

export function IconDoc({ className, size = 18 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
      <path d="M8.5 8h7M8.5 11.5h7M8.5 15h4.5" />
    </svg>
  );
}

export function IconDiamond({ className, size = 12 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 4.5 19 11l-7 8.5L5 11l7-6.5Z" />
    </svg>
  );
}

export function IconSprout({ className, size = 22 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M12 20.5v-6.2" />
      <path d="M12 14.3C12 10.6 9.2 8 5.5 8c0 3.8 2.8 6.3 6.5 6.3Z" />
      <path d="M12 14.3c0-3.2 2.3-5.6 5.5-5.6 0 3.2-2.3 5.6-5.5 5.6Z" />
      <path d="M8.6 20.5h6.8" />
    </svg>
  );
}

export function IconSettings({ className, size = 20 }: Props) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21h-4v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3v-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V3h4v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.1v4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </svg>
  );
}