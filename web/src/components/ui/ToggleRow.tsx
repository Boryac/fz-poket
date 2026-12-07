// 设置页通用开关行：标题 + 简短说明 + 右侧拨动开关。
export function ToggleRow({
  title,
  desc,
  value,
  onChange,
  className = '',
}: {
  title: string;
  desc: string;
  value: boolean;
  onChange: (value: boolean) => void;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 border-b border-[var(--line-200)] py-3 last:border-b-0 ${className}`}
    >
      <div className="min-w-0">
        <div className="text-[13px] font-bold">{title}</div>
        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--ink-500)' }}>{desc}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-label={title}
          onClick={() => onChange(!value)}
          className="relative h-7 w-12 rounded-full transition-colors"
          style={{ background: value ? 'var(--teal)' : 'var(--ink-300)' }}
        >
          <span className="absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all" style={{ left: value ? 22 : 2 }} />
        </button>
      </div>
    </div>
  );
}