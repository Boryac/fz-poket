import { useEffect, useState } from 'react'
import { Server, GitMerge, Plus } from 'lucide-react'
import { apiFetch } from '../api/client'
import { useAuthStore } from '../store/useAuthStore'
import { HighRiskConfirmModal } from '../components/common/HighRiskConfirmModal'

interface Realm {
  id: string
  name: string
  status: string
  isRecommended: boolean
  trafficWeight: number
  playerCount: number
  onlineCount: number
}

interface RollPolicy {
  name: string
  enabled: boolean
  autoOpenThreshold: number
  nextRealmPrefix: string
  weights: Record<string, number>
}

export function RealmsPage() {
  const { hasPerm } = useAuthStore()
  const canWrite = hasPerm('realm:write')
  const canMerge = hasPerm('realm:merge')

  const [realms, setRealms] = useState<Realm[]>([])
  const [policy, setPolicy] = useState<RollPolicy | null>(null)
  const [newId, setNewId] = useState('')
  const [newName, setNewName] = useState('')
  const [mergeSource, setMergeSource] = useState('')
  const [mergeTarget, setMergeTarget] = useState('s1')
  const [mergeConflicts, setMergeConflicts] = useState<any[]>([])
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [notice, setNotice] = useState('')

  const load = async () => {
    const [r, p] = await Promise.all([
      apiFetch<{ realms: Realm[] }>('api/realms'),
      apiFetch<RollPolicy>('api/realms/roll-policy'),
    ])
    setRealms(r.realms || [])
    setPolicy(p)
  }

  useEffect(() => {
    void load()
  }, [])

  const updateRealmStatus = async (r: Realm, status: string) => {
    await apiFetch('api/realms', {
      method: 'POST',
      body: JSON.stringify({ ...r, status }),
    })
    setNotice(`区服 ${r.name} 状态已切换为 ${status}`)
    await load()
  }

  const createRealm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newId.trim() || !newName.trim()) return
    await apiFetch('api/realms', {
      method: 'POST',
      body: JSON.stringify({ id: newId.trim(), name: newName.trim(), status: 'new', isRecommended: true, trafficWeight: 100 }),
    })
    setNewId('')
    setNewName('')
    setNotice('新服已开启并设为推荐服')
    await load()
  }

  const savePolicy = async () => {
    if (!policy) return
    await apiFetch('api/realms/roll-policy', {
      method: 'PUT',
      body: JSON.stringify(policy),
    })
    setNotice('自动滚服与导流策略已更新')
  }

  const runMergeCheck = async () => {
    const sources = mergeSource.split(/[\s,]+/).filter(Boolean)
    if (sources.length === 0) return
    const res = await apiFetch<{ conflicts: any[] }>('api/realms/merge/check', {
      method: 'POST',
      body: JSON.stringify({ sourceIds: sources, targetId: mergeTarget }),
    })
    setMergeConflicts(res.conflicts || [])
    setConfirmOpen(true)
  }

  const executeMerge = async (phrase: string) => {
    const sources = mergeSource.split(/[\s,]+/).filter(Boolean)
    await apiFetch('api/realms/merge/execute', {
      method: 'POST',
      body: JSON.stringify({ sourceIds: sources, targetId: mergeTarget, confirmPhrase: phrase }),
    })
    setConfirmOpen(false)
    setNotice('合服数据迁移已完成')
    await load()
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">区服与滚服 / 合服控制面板</h2>
          <p className="text-xs text-slate-400">管理区服负载状态、自动化创角滚服阈值与合服冲突检测</p>
        </div>
        {notice && <div className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 text-xs font-medium">{notice}</div>}
      </div>

      {/* Realm Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {realms.map((r) => (
          <div key={r.id} className="bg-white rounded-xl border border-slate-200/70 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-blue-600" />
                <span className="font-bold text-slate-900">{r.name}</span>
                <span className="text-xs font-mono text-slate-400">({r.id})</span>
              </div>
              {r.isRecommended && (
                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-600 text-[11px] font-semibold">默认推荐</span>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>创角数：<strong className="text-slate-900 tabular-nums">{r.playerCount}</strong></span>
              <span>导流权重：<strong className="text-blue-600 tabular-nums">{r.trafficWeight}%</strong></span>
            </div>
            {canWrite && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(['new', 'smooth', 'crowded', 'maintenance'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => void updateRealmStatus(r, st)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                      r.status === st ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {st === 'new' ? '新服' : st === 'smooth' ? '流畅' : st === 'crowded' ? '拥挤' : '维护中'}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Roll Policy */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200/70 p-5 space-y-4 text-sm">
          <h3 className="font-bold text-slate-900">自动化滚服与开服策略</h3>
          {policy && (
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={policy.enabled}
                  disabled={!canWrite}
                  onChange={(e) => setPolicy({ ...policy, enabled: e.target.checked })}
                />
                启用自动滚服（最新服达到创角阈值自动开启下一服）
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">自动开服创角阈值</label>
                  <input
                    type="number"
                    disabled={!canWrite}
                    value={policy.autoOpenThreshold}
                    onChange={(e) => setPolicy({ ...policy, autoOpenThreshold: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">新服命名前缀</label>
                  <input
                    disabled={!canWrite}
                    value={policy.nextRealmPrefix}
                    onChange={(e) => setPolicy({ ...policy, nextRealmPrefix: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>
              {canWrite && (
                <button onClick={() => void savePolicy()} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700">
                  保存滚服策略
                </button>
              )}
            </div>
          )}

          {canWrite && (
            <form onSubmit={createRealm} className="pt-3 border-t border-slate-100 flex flex-wrap gap-2 text-xs">
              <input value={newId} onChange={(e) => setNewId(e.target.value)} placeholder="区服ID (如 s2)" className="rounded-xl border border-slate-200 px-3 py-2 w-28" />
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="区服名称 (如 二区·鼓山)" className="rounded-xl border border-slate-200 px-3 py-2 flex-1" />
              <button type="submit" className="px-3.5 py-2 rounded-xl bg-slate-900 text-white font-medium inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> 手动开服
              </button>
            </form>
          )}
        </div>

        {/* Merge Tool */}
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200/70 p-5 space-y-4 text-sm">
          <div className="flex items-center gap-2">
            <GitMerge className="w-4 h-4 text-indigo-600" />
            <h3 className="font-bold text-slate-900">合服冲突检测与执行工具</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">待合并源区服 ID（逗号分隔）</label>
              <input
                value={mergeSource}
                onChange={(e) => setMergeSource(e.target.value)}
                placeholder="例如 s2,s3"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">目标主区服 ID</label>
              <input
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          {canMerge && (
            <button
              onClick={() => void runMergeCheck()}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
            >
              检测重名冲突并准备合服
            </button>
          )}
        </div>
      </div>

      <HighRiskConfirmModal
        open={confirmOpen}
        title="高危操作：执行跨服数据合并"
        impactSummary={`将源区服 [${mergeSource}] 合并至 [${mergeTarget}]，源区服将置为维护状态`}
        confirmPhrase="CONFIRM-MERGE"
        afterData={{ conflicts: mergeConflicts }}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={(p) => void executeMerge(p)}
      />
    </div>
  )
}
