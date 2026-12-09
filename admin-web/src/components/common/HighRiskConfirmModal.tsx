import { useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'

interface HighRiskConfirmModalProps {
  open: boolean
  title: string
  impactSummary: string
  confirmPhrase: string
  beforeData?: any
  afterData?: any
  loading?: boolean
  onCancel: () => void
  onConfirm: (phrase: string) => void
}

export function HighRiskConfirmModal({
  open,
  title,
  impactSummary,
  confirmPhrase,
  beforeData,
  afterData,
  loading = false,
  onCancel,
  onConfirm,
}: HighRiskConfirmModalProps) {
  const [input, setInput] = useState('')
  if (!open) return null

  const matched = input.trim() === confirmPhrase

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-amber-50/70">
          <div className="flex items-center gap-2.5 text-amber-800">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <h3 className="font-semibold text-base">{title}</h3>
          </div>
          <button
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-white/80"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-sm">
          <div className="rounded-xl bg-amber-50 border border-amber-200/80 p-3.5 text-amber-900">
            <div className="text-xs font-medium text-amber-700 mb-1">影响范围预览</div>
            <div className="font-medium">{impactSummary}</div>
          </div>

          {(beforeData !== undefined || afterData !== undefined) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-medium text-slate-500 mb-1.5">变更前快照 (Before)</div>
                <pre className="text-[11px] leading-relaxed text-slate-700 overflow-x-auto max-h-44">
                  {JSON.stringify(beforeData ?? {}, null, 2)}
                </pre>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                <div className="text-xs font-medium text-blue-700 mb-1.5">变更后预览 (After)</div>
                <pre className="text-[11px] leading-relaxed text-slate-800 overflow-x-auto max-h-44">
                  {JSON.stringify(afterData ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              请输入确认词 <code className="px-1.5 py-0.5 rounded bg-slate-100 text-rose-600 font-semibold">{confirmPhrase}</code> 以执行此高危操作：
            </label>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={confirmPhrase}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-100 bg-slate-50">
          <button
            type="button"
            onClick={() => {
              setInput('')
              onCancel()
            }}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-200/70"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!matched || loading}
            onClick={() => {
              onConfirm(input.trim())
              setInput('')
            }}
            className="px-4 py-2 rounded-xl text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {loading ? '执行中...' : '确认执行并记录审计'}
          </button>
        </div>
      </div>
    </div>
  )
}
