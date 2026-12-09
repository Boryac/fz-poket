import { useEffect, useState } from 'react'
import { Send, Plus, Trash2 } from 'lucide-react'
import { apiFetch } from '../api/client'
import { useAuthStore } from '../store/useAuthStore'
import { HighRiskConfirmModal } from '../components/common/HighRiskConfirmModal'

interface Attachment {
  type: 'dust' | 'fragment' | 'item'
  id: string
  qty: number
}

interface Campaign {
  id: string
  title: string
  targetMode: string
  status: string
  recipientCount: number
  createdBy: string
  createdAt: number
}

export function MailPage() {
  const { hasPerm } = useAuthStore()
  const canSend = hasPerm('mail:send')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [targetMode, setTargetMode] = useState<'uids' | 'filter' | 'all'>('uids')
  const [uidsText, setUidsText] = useState('')
  const [realmId, setRealmId] = useState('s1')
  const [activeOnly, setActiveOnly] = useState(false)
  const [attachments, setAttachments] = useState<Attachment[]>([{ type: 'fragment', id: '', qty: 20 }])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [notice, setNotice] = useState('')

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [previewCount, setPreviewCount] = useState(0)

  const loadCampaigns = async () => {
    const res = await apiFetch<{ campaigns: Campaign[] }>('api/mails/campaigns')
    setCampaigns(res.campaigns || [])
  }

  useEffect(() => {
    void loadCampaigns()
  }, [])

  const buildPayload = (confirmPhrase?: string) => ({
    title,
    body,
    targetMode,
    realmId,
    activeOnly,
    uids: uidsText.split(/[\s,]+/).filter(Boolean),
    attachments,
    confirmPhrase,
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice('')
    const preview = await apiFetch<{ recipientCount: number }>('api/mails/preview', {
      method: 'POST',
      body: JSON.stringify(buildPayload()),
    })
    if (targetMode === 'all') {
      setPreviewCount(preview.recipientCount)
      setConfirmOpen(true)
      return
    }
    await apiFetch('api/mails/send', {
      method: 'POST',
      body: JSON.stringify(buildPayload()),
    })
    setNotice(`邮件已发送，触达 ${preview.recipientCount} 名玩家`)
    setTitle('')
    setBody('')
    await loadCampaigns()
  }

  const confirmBroadcast = async (phrase: string) => {
    await apiFetch('api/mails/send', {
      method: 'POST',
      body: JSON.stringify(buildPayload(phrase)),
    })
    setConfirmOpen(false)
    setNotice(`全服邮件已发送（触达 ${previewCount} 名玩家）`)
    setTitle('')
    setBody('')
    await loadCampaigns()
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">邮件与道具补发系统</h2>
          <p className="text-xs text-slate-400">支持全服群发、区服/活跃条件筛选、批量 UID 补发与全服大额二次确认</p>
        </div>
        {notice && <div className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-medium">{notice}</div>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={handleSubmit} className="lg:col-span-7 bg-white rounded-xl border border-slate-200/70 p-5 space-y-4 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">邮件标题</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：服务器维护补偿"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">正文内容</label>
            <textarea
              rows={3}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="感谢各位旅人对福州文化探索的支持..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">触达范围模式</label>
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'uids', label: '指定 UID 列表' },
                { id: 'filter', label: '按条件筛选' },
                { id: 'all', label: '全服群发（高危）' },
              ].map((m) => (
                <button
                  type="button"
                  key={m.id}
                  onClick={() => setTargetMode(m.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    targetMode === m.id ? 'bg-blue-50 border-blue-500 text-blue-700' : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {targetMode === 'uids' && (
              <textarea
                rows={2}
                value={uidsText}
                onChange={(e) => setUidsText(e.target.value)}
                placeholder="输入多个玩家 UID，逗号或换行分隔"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-mono"
              />
            )}

            {targetMode === 'filter' && (
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/60 text-xs">
                <input
                  value={realmId}
                  onChange={(e) => setRealmId(e.target.value)}
                  placeholder="区服 ID 如 s1"
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                />
                <label className="flex items-center gap-1.5 text-slate-700">
                  <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />
                  仅近 7 日活跃玩家
                </label>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-600">附件道具 / 货币</label>
              <button
                type="button"
                onClick={() => setAttachments((a) => [...a, { type: 'dust', id: 'poi-sanfang', qty: 100 }])}
                className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> 添加附件
              </button>
            </div>
            {attachments.map((att, idx) => (
              <div key={idx} className="flex items-center gap-2 text-xs">
                <select
                  value={att.type}
                  onChange={(e) =>
                    setAttachments((list) =>
                      list.map((it, i) => (i === idx ? { ...it, type: e.target.value as any } : it)),
                    )
                  }
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                >
                  <option value="fragment">碎片</option>
                  <option value="dust">坊巷尘</option>
                  <option value="item">背包道具</option>
                </select>
                <input
                  value={att.id}
                  onChange={(e) =>
                    setAttachments((list) => list.map((it, i) => (i === idx ? { ...it, id: e.target.value } : it)))
                  }
                  placeholder={att.type === 'dust' ? 'poi-sanfang' : att.type === 'item' ? 'item_id' : '留空'}
                  className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
                <input
                  type="number"
                  min={1}
                  value={att.qty}
                  onChange={(e) =>
                    setAttachments((list) =>
                      list.map((it, i) => (i === idx ? { ...it, qty: Number(e.target.value) } : it)),
                    )
                  }
                  className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5 text-right"
                />
                <button
                  type="button"
                  onClick={() => setAttachments((list) => list.filter((_, i) => i !== idx))}
                  className="p-1.5 text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          {canSend && (
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700"
            >
              <Send className="w-4 h-4" /> 发送系统邮件
            </button>
          )}
        </form>

        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/70 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">补发任务记录</h3>
          <div className="space-y-2.5 max-h-[480px] overflow-y-auto">
            {campaigns.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200/80 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">{c.title}</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">{c.status}</span>
                </div>
                <div className="text-slate-500">
                  模式：{c.targetMode} · 触达 {c.recipientCount} 人 · 操作人 {c.createdBy}
                </div>
              </div>
            ))}
            {campaigns.length === 0 && <div className="text-xs text-slate-400 py-8 text-center">暂无发奖任务</div>}
          </div>
        </div>
      </div>

      <HighRiskConfirmModal
        open={confirmOpen}
        title="高危操作：全服邮件群发"
        impactSummary={`即将向全服 ${previewCount} 名玩家发送系统邮件【${title}】及附件`}
        confirmPhrase="CONFIRM-MAIL"
        afterData={{ title, targetMode, recipientCount: previewCount, attachments }}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={(p) => void confirmBroadcast(p)}
      />
    </div>
  )
}
