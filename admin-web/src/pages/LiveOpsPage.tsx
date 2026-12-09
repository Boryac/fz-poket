import { useEffect, useState } from 'react'
import { RotateCcw, UploadCloud, CheckCircle2, AlertTriangle } from 'lucide-react'
import { apiFetch } from '../api/client'
import { useAuthStore } from '../store/useAuthStore'
import { HighRiskConfirmModal } from '../components/common/HighRiskConfirmModal'

interface OddsResponse {
  version: string
  overridden: boolean
  effective: Record<string, Record<string, number>>
  defaults: Record<string, Record<string, number>>
}

interface ReleaseItem {
  id: number
  configKey: string
  version: string
  diffSummary: string
  status: string
  publishedBy: string
  publishedAt: number
}

export function LiveOpsPage() {
  const { hasPerm } = useAuthStore()
  const canWrite = hasPerm('liveops:write')
  const [tab, setTab] = useState<'odds' | 'announcements' | 'shop' | 'events'>('odds')
  const [odds, setOdds] = useState<OddsResponse | null>(null)
  const [draftOdds, setDraftOdds] = useState<Record<string, Record<string, number>>>({})
  const [summary, setSummary] = useState('')
  const [jsonText, setJsonText] = useState('{}')
  const [history, setHistory] = useState<ReleaseItem[]>([])
  const [notice, setNotice] = useState('')

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMeta, setConfirmMeta] = useState<{
    title: string
    impact: string
    phrase: string
    before: any
    after: any
    action: (phrase: string) => Promise<void>
  } | null>(null)

  const loadOdds = async () => {
    const [o, h] = await Promise.all([
      apiFetch<OddsResponse>('api/liveops/odds'),
      apiFetch<{ releases: ReleaseItem[] }>('api/liveops/odds/history'),
    ])
    setOdds(o)
    setDraftOdds(JSON.parse(JSON.stringify(o.effective || {})))
    setHistory(h.releases || [])
  }

  const loadKey = async (key: 'announcements' | 'shop' | 'events') => {
    const [cfg, h] = await Promise.all([
      apiFetch<{ payloadJson: string }>(`api/liveops/${key}`),
      apiFetch<{ releases: ReleaseItem[] }>(`api/liveops/${key}/history`),
    ])
    try {
      setJsonText(JSON.stringify(JSON.parse(cfg.payloadJson || '{}'), null, 2))
    } catch {
      setJsonText(cfg.payloadJson || '{}')
    }
    setHistory(h.releases || [])
  }

  useEffect(() => {
    if (tab === 'odds') {
      void loadOdds()
    } else {
      void loadKey(tab)
    }
  }, [tab])

  const packSum = (pack: string) => {
    const m = draftOdds[pack] || {}
    return Object.values(m).reduce((acc, v) => acc + Number(v || 0), 0)
  }

  const allSumsValid = ['S', 'A', 'B'].every((p) => Math.abs(packSum(p) - 1) <= 1e-6)

  const handlePublishOdds = async () => {
    const dry = await apiFetch<any>('api/liveops/odds/publish', {
      method: 'POST',
      body: JSON.stringify({ ...draftOdds, summary: summary || '概率热更', dryRun: true }),
    })
    setConfirmMeta({
      title: '高危操作：免停服热更新抽卡概率',
      impact: dry.impactSummary,
      phrase: dry.confirmPhrase,
      before: odds?.effective,
      after: draftOdds,
      action: async (phrase) => {
        await apiFetch('api/liveops/odds/publish', {
          method: 'POST',
          body: JSON.stringify({ ...draftOdds, summary: summary || '概率热更', confirmPhrase: phrase }),
        })
        setNotice('概率热更已推送至 Rust Engine 内核并即时生效')
        setConfirmOpen(false)
        await loadOdds()
      },
    })
    setConfirmOpen(true)
  }

  const handleResetOdds = () => {
    setConfirmMeta({
      title: '高危操作：重置为构建期默认概率',
      impact: '清除所有运行时概率覆盖，恢复 shared/odds.json 默认权重',
      phrase: 'CONFIRM-HOTFIX',
      before: odds?.effective,
      after: odds?.defaults,
      action: async (phrase) => {
        await apiFetch('api/liveops/odds/reset', {
          method: 'POST',
          body: JSON.stringify({ confirmPhrase: phrase }),
        })
        setNotice('已重置为构建期默认概率')
        setConfirmOpen(false)
        await loadOdds()
      },
    })
    setConfirmOpen(true)
  }

  const handlePublishJson = async () => {
    let parsed: any
    try {
      parsed = JSON.parse(jsonText)
    } catch {
      setNotice('JSON 格式不合法，请检查')
      return
    }
    const dry = await apiFetch<any>(`api/liveops/${tab}/publish`, {
      method: 'POST',
      body: JSON.stringify({ payload: parsed, summary: summary || `${tab} 热更新`, dryRun: true }),
    })
    setConfirmMeta({
      title: `推送 ${tab} 配置热更新`,
      impact: dry.impactSummary,
      phrase: dry.confirmPhrase,
      before: dry.before,
      after: parsed,
      action: async (phrase) => {
        await apiFetch(`api/liveops/${tab}/publish`, {
          method: 'POST',
          body: JSON.stringify({ payload: parsed, summary: summary || `${tab} 热更新`, confirmPhrase: phrase }),
        })
        setNotice(`${tab} 配置已热更新并保留历史快照`)
        setConfirmOpen(false)
        await loadKey(tab as any)
      },
    })
    setConfirmOpen(true)
  }

  const handleRollback = (rel: ReleaseItem) => {
    setConfirmMeta({
      title: `一键回滚配置至 ${rel.version}`,
      impact: `将 ${rel.configKey} 回滚至版本 ${rel.version}（发布人：${rel.publishedBy}）`,
      phrase: 'CONFIRM-ROLLBACK',
      before: { currentVersion: odds?.version },
      after: { rollbackTo: rel.version },
      action: async (phrase) => {
        await apiFetch(`api/liveops/${rel.configKey}/rollback/${rel.id}`, {
          method: 'POST',
          body: JSON.stringify({ confirmPhrase: phrase }),
        })
        setNotice(`已成功回滚至 ${rel.version}`)
        setConfirmOpen(false)
        if (tab === 'odds') await loadOdds()
        else await loadKey(tab)
      },
    })
    setConfirmOpen(true)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">游戏配置与免停服热更新 (LiveOps)</h2>
          <p className="text-xs text-slate-400">支持概率权重合法性校验、公告/活动排期与历史快照一键回滚</p>
        </div>
        {notice && <div className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 text-xs font-medium">{notice}</div>}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white rounded-xl border border-slate-200/70 p-1.5 w-fit">
        {[
          { id: 'odds', label: '抽卡概率热更' },
          { id: 'announcements', label: '公告与跑马灯' },
          { id: 'shop', label: '商城与礼包' },
          { id: 'events', label: '限时活动排期' },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id as any)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              tab === item.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/70 p-5 space-y-4">
          {tab === 'odds' ? (
            <>
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-slate-900">
                  当前生效版本：<code className="px-2 py-0.5 rounded bg-slate-100 text-blue-600">{odds?.version || '-'}</code>
                  {odds?.overridden && (
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-50 text-amber-600 text-xs">已启用热更覆盖</span>
                  )}
                </div>
                {canWrite && (
                  <button
                    onClick={handleResetOdds}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> 恢复默认
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(['S', 'A', 'B'] as const).map((pack) => {
                  const sum = packSum(pack)
                  const valid = Math.abs(sum - 1) <= 1e-6
                  const entries = Object.entries(draftOdds[pack] || {})
                  return (
                    <div key={pack} className="rounded-xl border border-slate-200 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-slate-900">{pack} 级卡包</span>
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold ${valid ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {valid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                          总和 {(sum * 100).toFixed(2)}%
                        </span>
                      </div>
                      <div className="space-y-2">
                        {entries.map(([rarity, weight]) => (
                          <div key={rarity} className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-700 w-10">{rarity}</span>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              max="1"
                              disabled={!canWrite}
                              value={weight}
                              onChange={(e) => {
                                const val = Number(e.target.value)
                                setDraftOdds((prev) => ({
                                  ...prev,
                                  [pack]: { ...prev[pack], [rarity]: val },
                                }))
                              }}
                              className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-right tabular-nums"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>

              {canWrite && (
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <input
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="填写本次热更变更说明（如：周年庆 S 包 SSR 概率 UP）"
                    className="flex-1 min-w-[220px] rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                  <button
                    disabled={!allSumsValid}
                    onClick={() => void handlePublishOdds()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-40"
                  >
                    <UploadCloud className="w-4 h-4" /> 校验并推送热更
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="text-sm font-bold text-slate-900">编辑配表：{tab}（JSON）</div>
              <textarea
                rows={14}
                disabled={!canWrite}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />
              {canWrite && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="变更说明..."
                    className="flex-1 min-w-[220px] rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                  <button
                    onClick={() => void handlePublishJson()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                  >
                    <UploadCloud className="w-4 h-4" /> 推送热更
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Version History & Rollback */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200/70 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">历史版本快照（一键回滚）</h3>
          <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
            {history.map((rel) => (
              <div key={rel.id} className="rounded-xl border border-slate-200/80 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-slate-800">{rel.version}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${rel.status === 'active' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
                    {rel.status}
                  </span>
                </div>
                <div className="text-slate-600">{rel.diffSummary || '无备注'}</div>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>{rel.publishedBy} · {new Date(rel.publishedAt * 1000).toLocaleString()}</span>
                  {canWrite && rel.status !== 'active' && (
                    <button
                      onClick={() => handleRollback(rel)}
                      className="text-blue-600 hover:underline font-medium"
                    >
                      回滚至此版
                    </button>
                  )}
                </div>
              </div>
            ))}
            {history.length === 0 && <div className="text-xs text-slate-400 py-6 text-center">暂无历史热更快照</div>}
          </div>
        </div>
      </div>

      {confirmMeta && (
        <HighRiskConfirmModal
          open={confirmOpen}
          title={confirmMeta.title}
          impactSummary={confirmMeta.impact}
          confirmPhrase={confirmMeta.phrase}
          beforeData={confirmMeta.before}
          afterData={confirmMeta.after}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={(p) => void confirmMeta.action(p)}
        />
      )}
    </div>
  )
}
