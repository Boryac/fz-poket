import { useEffect, useState } from 'react'
import { Download, Play, Save } from 'lucide-react'
import { apiFetch, apiUrl } from '../api/client'
import { useAuthStore } from '../store/useAuthStore'
import { HighRiskConfirmModal } from '../components/common/HighRiskConfirmModal'

export function SystemPage() {
  const { hasPerm } = useAuthStore()
  const canQuery = hasPerm('db:query')
  const canEdit = hasPerm('db:edit')
  const [tab, setTab] = useState<'audit' | 'server' | 'db'>('audit')

  const [auditLogs, setAuditLogs] = useState<any[]>([])
  const [serverLogs, setServerLogs] = useState<any[]>([])
  const [tables, setTables] = useState<any[]>([])
  const [sql, setSql] = useState('SELECT id, display_name, role, realm_id, created_at FROM players ORDER BY created_at DESC LIMIT 20')
  const [queryResult, setQueryResult] = useState<{ columns: string[]; rows: any[] } | null>(null)
  const [sqlErr, setSqlErr] = useState('')

  // Safe row edit
  const [editTable, setEditTable] = useState('players')
  const [editPk, setEditPk] = useState('')
  const [editField, setEditField] = useState('display_name')
  const [editValue, setEditValue] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    if (tab === 'audit') {
      void apiFetch<{ logs: any[] }>('api/logs/audit').then((r) => setAuditLogs(r.logs || []))
    } else if (tab === 'server') {
      void apiFetch<{ logs: any[] }>('api/logs/server').then((r) => setServerLogs(r.logs || []))
    } else if (tab === 'db' && canQuery) {
      void apiFetch<{ tables: any[] }>('api/db/tables').then((r) => setTables(r.tables || []))
    }
  }, [tab, canQuery])

  const runQuery = async () => {
    setSqlErr('')
    try {
      const res = await apiFetch<{ columns: string[]; rows: any[] }>('api/db/query', {
        method: 'POST',
        body: JSON.stringify({ sql }),
      })
      setQueryResult(res)
    } catch (err: any) {
      setSqlErr(err.message)
    }
  }

  const executeRowEdit = async (phrase: string) => {
    await apiFetch('api/db/row/update', {
      method: 'POST',
      body: JSON.stringify({
        table: editTable,
        pkValue: editPk,
        updates: { [editField]: editValue },
        confirmPhrase: phrase,
      }),
    })
    setConfirmOpen(false)
    await runQuery()
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">日志检索与安全数据库工具</h2>
          <p className="text-xs text-slate-400">全量 GM 操作审计快照、运行日志与受控只读 SQL / 白名单字段编辑</p>
        </div>
        {tab === 'audit' && (
          <a
            href={apiUrl('api/logs/audit?export=csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> 导出 CSV
          </a>
        )}
      </div>

      <div className="flex gap-2 bg-white rounded-xl border border-slate-200/70 p-1.5 w-fit">
        <button
          onClick={() => setTab('audit')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${tab === 'audit' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
        >
          GM 操作审计日志
        </button>
        <button
          onClick={() => setTab('server')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${tab === 'server' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
        >
          网关运行日志
        </button>
        {canQuery && (
          <button
            onClick={() => setTab('db')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${tab === 'db' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
          >
            可视化数据库工具
          </button>
        )}
      </div>

      {tab === 'audit' && (
        <div className="bg-white rounded-xl border border-slate-200/70 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
              <tr>
                <th className="px-4 py-3">时间</th>
                <th className="px-4 py-3">操作人 / IP</th>
                <th className="px-4 py-3">模块 / 动作</th>
                <th className="px-4 py-3">风险</th>
                <th className="px-4 py-3">影响摘要</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{new Date(l.createdAt * 1000).toLocaleString()}</td>
                  <td className="px-4 py-2.5 font-medium">{l.adminUsername} <span className="text-slate-400 font-mono">({l.ip})</span></td>
                  <td className="px-4 py-2.5 font-mono text-blue-700">{l.action}</td>
                  <td className="px-4 py-2.5">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      l.riskLevel === 'critical' ? 'bg-rose-50 text-rose-600' : l.riskLevel === 'high' ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {l.riskLevel}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{l.impactSummary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'server' && (
        <div className="bg-white rounded-xl border border-slate-200/70 overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
              <tr>
                <th className="px-4 py-2.5">时间</th>
                <th className="px-4 py-2.5">级别</th>
                <th className="px-4 py-2.5">请求</th>
                <th className="px-4 py-2.5">状态 / 耗时</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {serverLogs.map((l, i) => (
                <tr key={i}>
                  <td className="px-4 py-2 text-slate-400">{new Date(l.timestamp * 1000).toLocaleTimeString()}</td>
                  <td className="px-4 py-2">{l.level}</td>
                  <td className="px-4 py-2 text-slate-800">{l.method} {l.path}</td>
                  <td className="px-4 py-2">{l.status} ({l.latencyMs}ms)</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'db' && canQuery && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200/70 p-4 space-y-2">
            <div className="text-xs font-bold text-slate-800">数据表清单 ({tables.length})</div>
            <div className="space-y-1 max-h-96 overflow-y-auto text-xs">
              {tables.map((t) => (
                <button
                  key={t.name}
                  onClick={() => setSql(`SELECT * FROM ${t.name} LIMIT 30`)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-50 hover:text-blue-700 font-mono flex items-center justify-between"
                >
                  <span className="truncate">{t.name}</span>
                  {t.editable && <span className="text-[10px] text-amber-600">可编辑</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-9 space-y-4">
            <div className="bg-white rounded-xl border border-slate-200/70 p-4 space-y-3">
              <div className="text-xs font-bold text-slate-800">只读 SQL 查询台（仅限单条 SELECT，自动上限 200 行）</div>
              <textarea
                rows={3}
                value={sql}
                onChange={(e) => setSql(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs"
              />
              {sqlErr && <div className="text-xs text-rose-600">{sqlErr}</div>}
              <button
                onClick={() => void runQuery()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
              >
                <Play className="w-3.5 h-3.5" /> 执行只读查询
              </button>

              {queryResult && (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        {queryResult.columns.map((c) => (
                          <th key={c} className="px-3 py-2">{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {queryResult.rows.map((row, idx) => (
                        <tr key={idx}>
                          {queryResult.columns.map((c) => (
                            <td key={c} className="px-3 py-1.5 whitespace-nowrap max-w-[240px] truncate">
                              {String(row[c] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {canEdit && (
              <div className="bg-white rounded-xl border border-slate-200/70 p-4 space-y-3 text-xs">
                <div className="font-bold text-slate-800">白名单安全字段单行编辑（仅超管，需二次确认）</div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <select value={editTable} onChange={(e) => setEditTable(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 bg-white">
                    <option value="players">players</option>
                    <option value="server_realms">server_realms</option>
                    <option value="sensitive_words">sensitive_words</option>
                  </select>
                  <input value={editPk} onChange={(e) => setEditPk(e.target.value)} placeholder="主键 ID" className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input value={editField} onChange={(e) => setEditField(e.target.value)} placeholder="白名单字段名" className="rounded-xl border border-slate-200 px-3 py-2" />
                  <input value={editValue} onChange={(e) => setEditValue(e.target.value)} placeholder="新值" className="rounded-xl border border-slate-200 px-3 py-2" />
                </div>
                <button
                  onClick={() => setConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 text-white font-semibold hover:bg-amber-700"
                >
                  <Save className="w-3.5 h-3.5" /> 提交安全字段修改
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <HighRiskConfirmModal
        open={confirmOpen}
        title="高危操作：数据库白名单字段修改"
        impactSummary={`即将修改表 ${editTable} 主键 ${editPk} 的字段 ${editField} = ${editValue}`}
        confirmPhrase="CONFIRM-DB-EDIT"
        afterData={{ table: editTable, pkValue: editPk, [editField]: editValue }}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={(p) => void executeRowEdit(p)}
      />
    </div>
  )
}
