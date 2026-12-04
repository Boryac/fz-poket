import { Link } from 'react-router-dom';
import { POI_MAP } from '@/data/pois';
import { useGameStore } from '@/store/useGameStore';
import { IconArrowLeft } from '@/components/ui/Icons';

const RESULT_LABEL = { success: '成功', failed: '失败', pending: '进行中' } as const;

export default function RecordsPage() {
  const records = useGameStore((s) => s.checkins);
  const packs = useGameStore((s) => s.packs);

  const successCount = records.filter((item) => item.result === 'success').length;
  const openedCount = packs.filter((item) => item.status === 'opened').length;

  return (
    <div className="mx-auto flex h-full w-full max-w-[1100px] flex-col overflow-y-auto">
      <header className="flex items-center gap-3 border-b border-[var(--line-200)] px-5 py-4 lg:px-10 lg:py-5">
        <Link
          to="/play/packs"
          aria-label="返回"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line-200)]"
          style={{ color: 'var(--ink-900)' }}
        >
          <IconArrowLeft size={18} />
        </Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px]" style={{ color: 'var(--ink-500)' }}>记录</div>
          <h1 className="text-[17px] font-black">签到与开包</h1>
        </div>
      </header>

      <main className="flex-1 px-5 pb-32 pt-4 lg:px-10 lg:pb-12 lg:pt-6">
        <div className="grid grid-cols-2 gap-2 lg:max-w-[520px] lg:gap-3">
          <div className="rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-4">
            <div className="text-[11px]" style={{ color: 'var(--ink-500)' }}>成功签到</div>
            <div className="mt-1 text-[22px] font-black">{successCount}</div>
          </div>
          <div className="rounded-[var(--radius-16)] border border-[var(--line-200)] bg-[var(--surface-0)] p-4">
            <div className="text-[11px]" style={{ color: 'var(--ink-500)' }}>已开卡包</div>
            <div className="mt-1 text-[22px] font-black">{openedCount}</div>
          </div>
        </div>

        {records.length === 0 ? (
          <div className="mt-4 rounded-[var(--radius-20)] border border-dashed border-[var(--line-200)] p-8 text-center">
            <div className="text-[13px] font-bold">暂无记录</div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--ink-500)' }}>完成点位停留后在此查看</div>
          </div>
        ) : (
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {records
              .slice()
              .reverse()
              .map((record) => {
                const poi = POI_MAP[record.poiId];
                const color = record.result === 'success' ? 'var(--teal)' : record.result === 'failed' ? 'var(--danger)' : 'var(--ink-300)';
                return (
                  <li key={record.id} className="flex items-center justify-between rounded-[var(--radius-12)] border border-[var(--line-200)] bg-[var(--surface-0)] px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-bold">{poi?.name ?? record.poiId}</div>
                      <div className="mt-0.5 text-[10px]" style={{ color: 'var(--ink-500)' }}>
                        {new Date(record.startedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{ color, background: 'var(--surface-50)' }}
                    >
                      {RESULT_LABEL[record.result]}
                    </span>
                  </li>
                );
              })}
          </ul>
        )}
      </main>
    </div>
  );
}