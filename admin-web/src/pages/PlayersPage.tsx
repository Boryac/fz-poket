import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, History, Coins, ShieldAlert, X } from 'lucide-react'
import { apiFetch } from '../api/client'
import { useAuthStore } from '../store/useAuthStore'
import { HighRiskConfirmModal } from '../components/common/HighRiskConfirmModal'

interface PlayerSummary {
  id: string
  username: string
  displayName: string
  role: string
  realmId: string
  bannedUntil: number
  banReason: string
  mutedUntil: number
  dustTotal: number
  fragments: number
  cardCount: number
  createdAt: number
  lastActiveAt: number
}

interface BehaviorEvent {
  id: number
  eventType: string
  summary: string
  detailJson: string
  ip: string
  createdAt: number
}

export function PlayersPage() {
  const [searchParams] = useSearchParams()
  const { hasPerm } = useAuthStore()
  const [q, setQ] = useState(searchParams.get('q') || '')
  const [statusFilter, setStatusFilter] = useState('')
  const [players, setPlayers] = useState<PlayerSummary[]>([])
  const [total, setTotal] = useState(0)
  const [selected, setSelected] = useState<PlayerSummary | null>(null)
  const [timeline, setTimeline] = useState<BehaviorEvent[]>([])
  const [timelineType, setTimelineType] = useState('')
  const [drawerTab, setDrawerTab] = useState<'timeline' | 'assets' | 'status'>('timeline')

  // Asset adjustment form
  const [dustDelta, setDustDelta] = useState(0)
  const [fragDelta, setFragDelta] = useState(0)
  const [itemId, setItemId] = useState('')
  const [itemDelta, setItemDelta] = useState(0)
  const [reason, setReason] = useState('')

  // Status form
  const [role, setRole] = useState('player')
  const [banHours, setBanHours] = useState(0)
  const [banReason, setBanReason] = useState('')
  const [muteHours, setMuteHours] = useState(0)
  const [kickSession, setKickSession] = useState(true)

  // Confirm modal
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMeta, setConfirmMeta] = useState<{
    title: string
    impact: string
    phrase: string
    before: any
    after: any
    action: (phrase: string) => Promise<void>
  } | null>(null)
  const [msg, setMsg] = useState('')

  const loadPlayers = async (query = q) => {
    const res = await apiFetch<{ players: PlayerSummary[]; total: number }>(
      `api/players?q=${encodeURIComponent(query)}&status=${encodeURIComponent(statusFilter)}&pageSize=30`,
    )
    setPlayers(res.players || [])
    setTotal(res.total || 0)
  }

  useEffect(() => {
    void loadPlayers()
  }, [statusFilter])

  const openPlayer = async (p: PlayerSummary, tab: 'timeline' | 'assets' | 'status' = 'timeline') => {
    setSelected(p)
    setRole(p.role || 'player')
    setDrawerTab(tab)
    const res = await apiFetch<{ events: BehaviorEvent[] }>(
      `api/players/${p.id}/timeline?types=${encodeURIComponent(timelineType)}`,
    )
    setTimeline(res.events || [])
  }

  const refreshTimeline = async (pid: string, tType: string) => {
    setTimelineType(tType)
    const res = await apiFetch<{ events: BehaviorEvent[] }>(
      `api/players/${pid}/timeline?types=${encodeURIComponent(tType)}`,
    )
    setTimeline(res.events || [])
  }

  const triggerAssetConfirm = async () => {
    if (!selected) return
    const dry = await apiFetch<any>(`api/players/${selected.id}/assets`, {
      method: 'POST',
      body: JSON.stringify({
        dustDelta,
        fragmentDelta: fragDelta,
        itemId,
        itemDelta,
        reason: reason || 'GM 资产补偿',
        dryRun: true,
      }),
    })
    setConfirmMeta({
      title: '高危操作：修改玩家资产',
      impact: dry.impactSummary,
      phrase: dry.confirmPhrase,
      before: dry.before?.summary,
      after: dry.proposed,
      action: async (phrase) => {
        await apiFetch(`api/players/${selected.id}/assets`, {
          method: 'POST',
          body: JSON.stringify({
            dustDelta,
            fragmentDelta: fragDelta,
            itemId,
            itemDelta,
            reason: reason || 'GM 资产补偿',
            confirmPhrase: phrase,
          }),
        })
        setMsg('资产调整成功并已写入审计日志')
        setConfirmOpen(false)
        await loadPlayers()
      },
    })
    setConfirmOpen(true)
  }

  const triggerStatusConfirm = async () => {
    if (!selected) return
    const now = Math.floor(Date.now() / 1000)
    const bannedUntil = banHours < 0 ? -1 : banHours > 0 ? now + banHours * 3600 : 0
    const mutedUntil = muteHours > 0 ? now + muteHours * 3600 : 0
    const body = { role, bannedUntil, banReason, mutedUntil, kickSession }
    const dry = await apiFetch<any>(`api/players/${selected.id}/status`, {
      method: 'POST',
      body: JSON.stringify({ ...body, dryRun: true }),
    })
    setConfirmMeta({
      title: '高危操作：玩家封禁 / 权限变更',
      impact: dry.impactSummary,
      phrase: dry.confirmPhrase,
      before: dry.before?.summary,
      after: dry.proposed,
      action: async (phrase) => {
        await apiFetch(`api/players/${selected.id}/status`, {
          method: 'POST',
          body: JSON.stringify({ ...body, confirmPhrase: phrase }),
        })
        setMsg('玩家状态已更新并踢除在线会话')
        setConfirmOpen(false)
        await loadPlayers()
      },
    })
    setConfirmOpen(true)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">玩家管理与行为追踪</h2>
          <p className="text-xs text-slate-400">支持 UID/昵称检索、资产修改、封禁升权与客诉行为时间轴还原（共 {total} 人）</p>
        </div>
        {msg && <div className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-medium">{msg}</div>}
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200/70 p-4 flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void loadPlayers()
          }}
          className="flex-1 min-w-[220px] flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索 UID / 用户名 / 昵称..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700">
            检索
          </button>
        </form>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
        >
          <option value="">全部状态</option>
          <option value="banned">封禁中</option>
          <option value="muted">禁言中</option>
          <option value="gm">测试员 / GM</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200/70 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
              <tr>
                <th className="px-4 py-3 font-medium">玩家 UID / 昵称</th>
                <th className="px-4 py-3 font-medium">区服 / 身份</th>
                <th className="px-4 py-3 font-medium">尘 / 碎片 / 卡牌</th>
                <th className="px-4 py-3 font-medium">状态</th>
                <th className="px-4 py-3 font-medium text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {players.map((p) => {
                const now = Math.floor(Date.now() / 1000)
                const isBanned = p.bannedUntil === -1 || p.bannedUntil > now
                const isMuted = p.mutedUntil > now
                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{p.displayName || p.username || '匿名旅人'}</div>
                      <div className="text-[11px] font-mono text-slate-400">{p.id}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs mr-1.5">{p.realmId}</span>
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-xs">{p.role}</span>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-xs">
                      <span className="font-semibold text-slate-800">{p.dustTotal}</span> 尘 ·{' '}
                      <span className="font-semibold text-amber-600">{p.fragments}</span> 碎 ·{' '}
                      <span className="font-semibold text-indigo-600">{p.cardCount}</span> 卡
                    </td>
                    <td className="px-4 py-3">
                      {isBanned ? (
                        <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 text-xs font-medium">封禁中</span>
                      ) : isMuted ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-600 text-xs font-medium">禁言中</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-xs font-medium">正常</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => void openPlayer(p, 'timeline')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                      >
                        <History className="w-3.5 h-3.5" /> 时间轴
                      </button>
                      {hasPerm('player:write') && (
                        <button
                          onClick={() => void openPlayer(p, 'assets')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-xs font-medium text-blue-700"
                        >
                          <Coins className="w-3.5 h-3.5" /> 资产
                        </button>
                      )}
                      {hasPerm('player:sanction') && (
                        <button
                          onClick={() => void openPlayer(p, 'status')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-xs font-medium text-amber-700"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" /> 管控
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
              {players.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                    暂无匹配玩家记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slide-over Detail & Timeline Drawer */}
      {selected && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/35" onClick={() => setSelected(null)} />
          <div className="relative w-full max-w-xl bg-white h-full shadow-2xl flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">{selected.displayName || selected.id}</h3>
                <div className="text-xs font-mono text-slate-400">{selected.id}</div>
              </div>
              <button onClick={() => setSelected(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 pt-3 border-b border-slate-100 flex gap-4 text-sm">
              <button
                onClick={() => setDrawerTab('timeline')}
                className={`pb-2.5 font-medium border-b-2 ${drawerTab === 'timeline' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'}`}
              >
                行为时间轴
              </button>
              {hasPerm('player:write') && (
                <button
                  onClick={() => setDrawerTab('assets')}
                  className={`pb-2.5 font-medium border-b-2 ${drawerTab === 'assets' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'}`}
                >
                  资产修改
                </button>
              )}
              {hasPerm('player:sanction') && (
                <button
                  onClick={() => setDrawerTab('status')}
                  className={`pb-2.5 font-medium border-b-2 ${drawerTab === 'status' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'}`}
                >
                  封禁 / 升权
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {drawerTab === 'timeline' && (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {['', 'login', 'gacha', 'battle', 'shop', 'chat', 'mail', 'admin_op'].map((t) => (
                      <button
                        key={t || 'all'}
                        onClick={() => void refreshTimeline(selected.id, t)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                          timelineType === t ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {t || '全部事件'}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2.5">
                    {timeline.map((ev) => (
                      <div key={ev.id} className="rounded-xl border border-slate-200/80 p-3 text-xs">
                        <div className="flex items-center justify-between mb-1">
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold">{ev.eventType}</span>
                          <span className="text-slate-400 tabular-nums">
                            {new Date(ev.createdAt * 1000).toLocaleString()}
                          </span>
                        </div>
                        <div className="font-medium text-slate-800">{ev.summary}</div>
                        {ev.ip && <div className="text-[11px] text-slate-400 mt-1">IP: {ev.ip}</div>}
                      </div>
                    ))}
                    {timeline.length === 0 && (
                      <div className="text-center py-8 text-xs text-slate-400">暂无该类型的行为记录</div>
                    )}
                  </div>
                </>
              )}

              {drawerTab === 'assets' && (
                <div className="space-y-3 text-sm">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">坊巷尘增减（正数发放，负数扣除）</label>
                    <input
                      type="number"
                      value={dustDelta}
                      onChange={(e) => setDustDelta(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">碎片增减</label>
                    <input
                      type="number"
                      value={fragDelta}
                      onChange={(e) => setFragDelta(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">道具 ID（可选）</label>
                      <input
                        value={itemId}
                        onChange={(e) => setItemId(e.target.value)}
                        placeholder="如 lucky_charm"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">道具数量增减</label>
                      <input
                        type="number"
                        value={itemDelta}
                        onChange={(e) => setItemDelta(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">操作原因（写入审计日志）</label>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="例如：客诉掉单补发"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <button
                    onClick={() => void triggerAssetConfirm()}
                    className="w-full py-2.5 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700"
                  >
                    预览影响并提交资产修改
                  </button>
                </div>
              )}

              {drawerTab === 'status' && (
                <div className="space-y-3 text-sm">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">账号权限等级</label>
                    <select value={role} onChange={(e) => setRole(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white">
                      <option value="player">普通玩家 (player)</option>
                      <option value="tester">内部测试员 (tester)</option>
                      <option value="gm">游戏管理员 (gm)</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">封禁时长（小时，0解封，-1永久）</label>
                      <input
                        type="number"
                        value={banHours}
                        onChange={(e) => setBanHours(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">禁言时长（小时，0解除）</label>
                      <input
                        type="number"
                        value={muteHours}
                        onChange={(e) => setMuteHours(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">封禁/管控原因</label>
                    <input
                      value={banReason}
                      onChange={(e) => setBanReason(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input type="checkbox" checked={kickSession} onChange={(e) => setKickSession(e.target.checked)} />
                    立即踢下线（清除玩家所有在线会话）
                  </label>
                  <button
                    onClick={() => void triggerStatusConfirm()}
                    className="w-full py-2.5 rounded-xl bg-amber-600 text-white font-semibold hover:bg-amber-700"
                  >
                    预览影响并执行管控
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
