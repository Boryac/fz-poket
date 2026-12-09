import { useEffect, useState } from 'react'
import { ShieldBan, VolumeX, Plus, Trash2, Radio } from 'lucide-react'
import { apiFetch, apiUrl } from '../api/client'
import { useAuthStore } from '../store/useAuthStore'

interface ChatMsg {
  id: number
  channel: string
  senderId: string
  senderName: string
  content: string
  flagged: boolean
  matchedRule: string
  blocked: boolean
  createdAt: number
}

interface SensitiveWord {
  id: number
  pattern: string
  isRegex: boolean
  action: string
}

export function SocialPage() {
  const { hasPerm } = useAuthStore()
  const canModerate = hasPerm('social:moderate')
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [words, setWords] = useState<SensitiveWord[]>([])
  const [pattern, setPattern] = useState('')
  const [isRegex, setIsRegex] = useState(false)
  const [action, setAction] = useState('block')
  const [relPlayerId, setRelPlayerId] = useState('')
  const [relations, setRelations] = useState<any>(null)
  const [notice, setNotice] = useState('')

  const loadWords = async () => {
    const res = await apiFetch<{ words: SensitiveWord[] }>('api/social/words')
    setWords(res.words || [])
  }

  useEffect(() => {
    void loadWords()
    const es = new EventSource(apiUrl('api/social/stream'), { withCredentials: true })
    es.addEventListener('snapshot', (ev) => {
      try {
        setMessages(JSON.parse((ev as MessageEvent).data) || [])
      } catch {
        // ignore
      }
    })
    es.addEventListener('message', (ev) => {
      try {
        const m = JSON.parse((ev as MessageEvent).data) as ChatMsg
        setMessages((prev) => [m, ...prev].slice(0, 100))
      } catch {
        // ignore
      }
    })
    return () => es.close()
  }, [])

  const addWord = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pattern.trim()) return
    await apiFetch('api/social/words', {
      method: 'POST',
      body: JSON.stringify({ pattern, isRegex, action }),
    })
    setPattern('')
    setNotice('敏感词规则已热更新生效')
    await loadWords()
  }

  const removeWord = async (id: number) => {
    await apiFetch(`api/social/words/${id}`, { method: 'DELETE' })
    await loadWords()
  }

  const sanction = async (playerId: string, act: 'mute_1h' | 'kick' | 'ban_perm') => {
    await apiFetch('api/social/sanction', {
      method: 'POST',
      body: JSON.stringify({ playerId, action: act, reason: '实时聊天监控风控处置' }),
    })
    setNotice(`已对 ${playerId} 执行 ${act}`)
  }

  const lookupRelations = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!relPlayerId.trim()) return
    const res = await apiFetch(`api/social/relations?playerId=${encodeURIComponent(relPlayerId.trim())}`)
    setRelations(res)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">社交监控与内容风控</h2>
          <p className="text-xs text-slate-400">实时 SSE 监控世界/公会/私聊消息流，动态热更新敏感词正则与一键禁言封号</p>
        </div>
        {notice && <div className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 text-xs font-medium">{notice}</div>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Live Chat Stream */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/70 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-500 animate-pulse" /> 实时消息监控流
            </h3>
            <span className="text-xs text-slate-400">共 {messages.length} 条</span>
          </div>
          <div className="space-y-2 max-h-[480px] overflow-y-auto">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border p-3 text-xs ${
                  m.flagged ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50/60 border-slate-200/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-semibold">{m.channel}</span>
                    <span className="font-semibold text-slate-800">{m.senderName}</span>
                    <span className="font-mono text-[11px] text-slate-400">{m.senderId.slice(0, 10)}</span>
                    {m.flagged && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold">
                        命中规则: {m.matchedRule}
                      </span>
                    )}
                  </div>
                  {canModerate && (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => void sanction(m.senderId, 'mute_1h')}
                        className="p-1 rounded bg-amber-100 text-amber-700 hover:bg-amber-200"
                        title="禁言 1 小时"
                      >
                        <VolumeX className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void sanction(m.senderId, 'ban_perm')}
                        className="p-1 rounded bg-rose-100 text-rose-700 hover:bg-rose-200"
                        title="永久封号"
                      >
                        <ShieldBan className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="text-slate-800">{m.content}</div>
              </div>
            ))}
            {messages.length === 0 && (
              <div className="text-center py-10 text-xs text-slate-400">等待实时消息进入...</div>
            )}
          </div>
        </div>

        {/* Sensitive Words & Social Relations */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200/70 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">动态敏感词与正则拦截库</h3>
            {canModerate && (
              <form onSubmit={addWord} className="space-y-2 text-xs">
                <div className="flex gap-2">
                  <input
                    value={pattern}
                    onChange={(e) => setPattern(e.target.value)}
                    placeholder="敏感词或正则表达式（如 加微信.*）"
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2"
                  />
                  <button type="submit" className="px-3 py-2 rounded-xl bg-blue-600 text-white font-medium inline-flex items-center gap-1">
                    <Plus className="w-3.5 h-3.5" /> 添加
                  </button>
                </div>
                <div className="flex items-center gap-4 text-slate-600">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={isRegex} onChange={(e) => setIsRegex(e.target.checked)} />
                    正则表达式
                  </label>
                  <select value={action} onChange={(e) => setAction(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 bg-white">
                    <option value="block">直接拦截</option>
                    <option value="mask">星号脱敏</option>
                    <option value="warn">仅预警标记</option>
                  </select>
                </div>
              </form>
            )}

            <div className="space-y-1.5 max-h-52 overflow-y-auto">
              {words.map((w) => (
                <div key={w.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 text-xs">
                  <div>
                    <code className="font-semibold text-slate-800">{w.pattern}</code>
                    <span className="ml-2 text-[11px] text-slate-400">{w.isRegex ? '正则' : '关键词'} · {w.action}</span>
                  </div>
                  {canModerate && (
                    <button onClick={() => void removeWord(w.id)} className="text-slate-400 hover:text-rose-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/70 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">玩家社交关系检索</h3>
            <form onSubmit={lookupRelations} className="flex gap-2 text-xs">
              <input
                value={relPlayerId}
                onChange={(e) => setRelPlayerId(e.target.value)}
                placeholder="输入玩家 UID 查询好友与墙贴"
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2"
              />
              <button type="submit" className="px-3 py-2 rounded-xl bg-slate-900 text-white font-medium">
                查询
              </button>
            </form>
            {relations && (
              <pre className="rounded-xl bg-slate-50 p-3 text-[11px] text-slate-700 overflow-x-auto max-h-40">
                {JSON.stringify(relations, null, 2)}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
