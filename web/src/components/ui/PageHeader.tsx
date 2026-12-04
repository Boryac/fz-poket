import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowLeft } from '@/components/ui/Icons';

interface Props {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  action?: ReactNode;
  backTo?: string;
  backLabel?: string;
  sticky?: boolean;
  size?: 'page' | 'sub';
  className?: string;
}

export function PageHeader({
  title,
  eyebrow = 'FZ POKET!',
  subtitle,
  action,
  backTo,
  backLabel = '返回',
  sticky = false,
  size = 'page',
  className = '',
}: Props) {
  return (
    <header
      className={`flex items-center gap-3 ${sticky ? 'sticky top-0 z-20 border-b border-[var(--line-200)] bg-[var(--surface-0)]/92 backdrop-blur-xl' : 'pb-3 pt-5 lg:pb-5 lg:pt-7'} ${className}`}
    >
      {backTo && (
        <Link
          to={backTo}
          aria-label={backLabel}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line-200)] bg-[var(--surface-0)] transition-colors hover:bg-[var(--surface-50)]"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconArrowLeft size={18} />
        </Link>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-bold tracking-[2px] lg:hidden" style={{ color: 'var(--ink-500)' }}>
          {eyebrow}
        </div>
        <h1
          className={`font-display font-black leading-tight ${
            size === 'page' ? 'text-[26px] lg:text-[34px]' : 'text-[20px] lg:text-[28px]'
          }`}
        >
          {title}
        </h1>
        {subtitle && (
          <div className="mt-1 text-[11px] font-medium lg:text-[12px]" style={{ color: 'var(--ink-500)' }}>
            {subtitle}
          </div>
        )}
      </div>
      {action}
    </header>
  );
}
