import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import { ShieldCheck, Lock, KeyRound, AlertCircle } from 'lucide-react'
import { apiFetch } from '../api/client'
import { useAuthStore, AdminProfile } from '../store/useAuthStore'

export function LoginPage() {
  const navigate = useNavigate()
  const { setSession } = useAuthStore()

  const [step, setStep] = useState<'password' | 'totp'>('password')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [mfaTicket, setMfaTicket] = useState('')
  const [totpSetup, setTotpSetup] = useState(false)
  const [otpauthUrl, setOtpauthUrl] = useState('')
  const [totpSecret, setTotpSecret] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!otpauthUrl) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(otpauthUrl, { width: 180, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [otpauthUrl])

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await apiFetch<{
        mfaTicket: string
        totpSetup: boolean
        otpauthUrl: string
        secret: string
      }>('api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      })
      setMfaTicket(res.mfaTicket)
      setTotpSetup(res.totpSetup)
      setOtpauthUrl(res.otpauthUrl || '')
      setTotpSecret(res.secret || '')
      setStep('totp')
    } catch (err: any) {
      setError(err.message || '登录失败')
    } finally {
      setLoading(false)
    }
  }

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await apiFetch<{ admin: AdminProfile; csrfToken: string }>('api/auth/totp/verify', {
        method: 'POST',
        body: JSON.stringify({ mfaTicket, code }),
      })
      setSession(res.admin, res.csrfToken)
      navigate('/dashboard', { replace: true })
    } catch (err: any) {
      setError(err.message || '验证码校验失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-100/90 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-5 text-white">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6" />
            <div>
              <h1 className="text-lg font-bold tracking-tight">FZ Poket! GM 运营后台</h1>
              <p className="text-xs text-blue-100 mt-0.5">隐蔽子路径准入 · 强制 TOTP 双因素认证</p>
            </div>
          </div>
        </div>

        <div className="p-6">
          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'password' ? (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">管理员账号</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="请输入预设管理员账号"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">登录密码</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码（连续失败 5 次锁定 15 分钟）"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {loading ? '校验中...' : '下一步：动态口令验证'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleTotpSubmit} className="space-y-4">
              {totpSetup && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-center space-y-2.5">
                  <div className="text-xs font-semibold text-slate-800">首次登录请绑定身份验证器（TOTP）</div>
                  <p className="text-[11px] text-slate-500">
                    请使用 Google Authenticator / Microsoft Authenticator / 1Password 扫描下方二维码
                  </p>
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="TOTP QR"
                      className="mx-auto rounded-lg border border-slate-200 bg-white p-1.5"
                    />
                  )}
                  <div className="text-[11px] text-slate-500">
                    手动密钥：<code className="px-1.5 py-0.5 bg-white border border-slate-200 rounded text-slate-800 select-all">{totpSecret}</code>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">6 位 TOTP 动态验证码</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-center tracking-[0.4em] font-mono text-base font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setStep('password')
                    setCode('')
                    setError('')
                  }}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50"
                >
                  返回
                </button>
                <button
                  type="submit"
                  disabled={loading || code.length !== 6}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  {loading ? '验证中...' : '验证并进入工作台'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
