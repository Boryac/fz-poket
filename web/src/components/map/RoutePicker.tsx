import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Poi } from '@/types';
import { IconCheck, IconChevronDown, IconChevronUp } from '@/components/ui/Icons';

export interface RouteCandidate {
  key: string;
  label: string;
  hint: string;
}

interface Props {
  startCandidates: RouteCandidate[];
  startKey: string | null;
  destination: Poi;
  destinationCandidates: RouteCandidate[];
  onSelectStart: (key: string) => void;
  onCycleStart: (direction: 1 | -1) => void;
  onSelectDestination: (key: string) => void;
  onCycleDestination: (direction: 1 | -1) => void;
}

function RouteSelect({
  label,
  value,
  options,
  placeholder,
  trailing,
  onChange,
}: {
  label: string;
  value: string | null;
  options: RouteCandidate[];
  placeholder?: string;
  trailing?: ReactNode;
  onChange: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();
  const selected = options.find((option) => option.key === value) ?? null;

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => activeOptionRef.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={rootRef}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            role="combobox"
            aria-label={label}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listboxId}
            onClick={() => setOpen((current) => !current)}
            className="mt-1 flex w-full items-center justify-between gap-2 rounded-[14px] border px-3 py-2 text-left transition-all"
            style={{
              borderColor: open ? 'var(--ink-900)' : 'var(--line-200)',
              background: open ? 'var(--surface-0)' : 'var(--surface-50)',
              boxShadow: open ? '0 0 0 3px rgba(14,124,116,0.10)' : undefined,
            }}
          >
            <span className="truncate text-[17px] font-black leading-tight" style={{ color: selected ? 'var(--ink-900)' : 'var(--ink-300)' }}>
              {selected?.label ?? placeholder ?? '请选择'}
            </span>
            <span className="shrink-0" style={{ color: open ? 'var(--ink-900)' : 'var(--ink-300)' }}>
              <IconChevronDown size={16} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
            </span>
          </button>
        </div>
        {trailing && <div className="shrink-0 self-center">{trailing}</div>}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={listboxId}
            role="listbox"
            aria-label={label}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div
              className="mt-2 max-h-[260px] overflow-y-auto rounded-[16px] border p-1.5"
              style={{
                borderColor: 'var(--line-200)',
                background: 'var(--surface-0)',
                boxShadow: '0 12px 30px rgba(20,30,50,0.12)',
              }}
            >
              {options.map((option) => {
                const active = option.key === value;
                return (
                  <button
                    key={option.key}
                    ref={active ? activeOptionRef : undefined}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onChange(option.key);
                      setOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-left transition-colors hover:bg-[var(--surface-50)]"
                    style={{
                      background: active ? 'var(--ink-900)' : undefined,
                      color: active ? '#FFFFFF' : 'var(--ink-900)',
                    }}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-bold">{option.label}</span>
                      <span
                        className="mt-0.5 block truncate text-[10px] font-medium"
                        style={{ color: active ? 'rgba(255,255,255,0.62)' : 'var(--ink-300)' }}
                      >
                        {option.hint}
                      </span>
                    </span>
                    {active && (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--lime)', color: 'var(--ink-900)' }}>
                        <IconCheck size={12} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Stepper({ label, onCycle }: { label: string; onCycle: (direction: 1 | -1) => void }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-[12px]" style={{ background: 'var(--surface-50)' }}>
      <button type="button" aria-label={`切换上一个${label}`} onClick={() => onCycle(-1)} className="flex h-5 w-9 items-center justify-center" style={{ color: 'var(--ink-500)' }}>
        <IconChevronUp size={14} />
      </button>
      <span className="mx-auto h-px w-5" style={{ background: 'var(--line-200)' }} />
      <button type="button" aria-label={`切换下一个${label}`} onClick={() => onCycle(1)} className="flex h-5 w-9 items-center justify-center" style={{ color: 'var(--ink-500)' }}>
        <IconChevronDown size={14} />
      </button>
    </div>
  );
}

export function RoutePicker({
  startCandidates,
  startKey,
  destination,
  destinationCandidates,
  onSelectStart,
  onCycleStart,
  onSelectDestination,
  onCycleDestination,
}: Props) {
  return (
    <div className="space-y-4">
      <section>
        <div className="flex items-start gap-3">
          <div className="mt-1 flex w-3 shrink-0 flex-col items-center">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: startKey ? 'var(--ink-900)' : 'var(--line-200)' }} />
            <span className="my-1 h-5 w-px" style={{ background: 'var(--line-200)' }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-bold tracking-[1.5px]" style={{ color: 'var(--ink-300)' }}>FROM · 起点</div>
            <RouteSelect
              label="选择起点"
              value={startKey}
              options={startCandidates}
              placeholder="未选择起点"
              trailing={<Stepper label="起点" onCycle={onCycleStart} />}
              onChange={onSelectStart}
            />
          </div>
        </div>
      </section>

      <section>
        <div className="flex items-start gap-3">
          <div className="ml-[4px] mt-1 flex w-3 shrink-0 justify-center">
            <span className="h-3 w-3 rounded-full border-2" style={{ borderColor: 'var(--ink-900)', background: 'var(--surface-0)' }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-bold tracking-[1.5px]" style={{ color: 'var(--gold)' }}>TO · 目的地 · {destination.level} 级点位</div>
            <RouteSelect
              label="选择目的地"
              value={destination.id}
              options={destinationCandidates}
              trailing={<Stepper label="目的地" onCycle={onCycleDestination} />}
              onChange={onSelectDestination}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
