import { useEffect, useState } from 'react'
import { ShieldCheck, UserPlus, RotateCcw } from 'lucide-react'
import { apiFetch } from '../api/client'

export function SecurityPage() {
  const [admins, setAdmins] = useState<any[]>([])
  const [roles, setRoles] = useState<any[]>([])
  const [policy, setPolicy] = useState<any>(null)
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [roleId, setRoleId] = useState('operator')
  const [notice, setNotice] = useState('')

  const load = async () => {
    const [a, r, p] = await Promise.all([
      apiFetch<{ admins: any[] }>('api/security/admins'),
      apiFetch<{ roles: any[] }>('api/security/roles'),
      apiFetch<any>('api/security/policy'),
    ])
    setAdmins(a.admins || [])
    setRoles(r.roles || [])
    setPolicy(p)
  }

  useEffect(() => {
    void load()
  }, [])

  const createAdmin = async (e: React.FormEvent) => {
    e.preventDefault()
    await apiFetch('api/security/admins', {
      method: 'POST',
      body: JSON.stringify({ username, displayName, password, roleId }),
    })
    setUsername('')
    setDisplayName('')
    setPassword('')
    setNotice('已新增管理员账号（首次登录将强制绑定 TOTP）')
    await load()
  }

  const resetTotp = async (id: string) => {
    await apiFetch(`api/security/admins/${id}/reset-totp`, { method: 'POST' })
    setNotice('已重置 TOTP 绑定状态')
    await load()
  }

  const toggleStatus = async (a: any) => {
    const next = a.status === 'active' ? 'disabled' : 'active'
    await apiFetch(`api/security/admins/${a.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ roleId: a.roleId, status: next }),
    })
    await load()
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">权限与安全中心 (RBAC & MFA)</h2>
          <p className="text-xs text-slate-400">仅超级管理员可访问：管理后台账号、角色权限矩阵与安全策略</p>
        </div>
        {notice && <div className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-medium">{notice}</div>}
      </div>

      {/* Security Policy Banner */}
      {policy && (
        <div className="bg-white rounded-xl border border-slate-200/70 p-4 flex flex-wrap gap-4 text-xs">
          <div className="flex items-center gap-2 text-emerald-700 font-medium">
            <ShieldCheck className="w-4 h-4" />
            公开注册：已关闭
          </div>
          <div>强制 MFA：{policy.mfaMode}</div>
          <div>防爆破锁定：连续失败 {policy.lockoutThreshold} 次锁定 {policy.lockoutMinutes} 分钟</div>
          <div>IP 白名单：{policy.ipAllowlistActive ? policy.ipAllowlist : '未限制（可通过 ADMIN_IP_ALLOWLIST 开启）'}</div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Admins Table + Create Form */}
        <div className="lg:col-span-7 space-y-4">
          <form onSubmit={createAdmin} className="bg-white rounded-xl border border-slate-200/70 p-5 space-y-3 text-xs">
            <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4 text-blue-600" /> 新增内部管理员
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="用户名" className="rounded-xl border border-slate-200 px-3 py-2" />
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="显示名称" className="rounded-xl border border-slate-200 px-3 py-2" />
              <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="初始密码（≥8位）" className="rounded-xl border border-slate-200 px-3 py-2" />
              <select value={roleId} onChange={(e) => setRoleId(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 bg-white">
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name} ({r.id})</option>
                ))}
              </select>
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700">
              创建管理员
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200/70 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="px-4 py-3">账号</th>
                  <th className="px-4 py-3">角色</th>
                  <th className="px-4 py-3">TOTP</th>
                  <th className="px-4 py-3">状态</th>
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {admins.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{a.username}</div>
                      <div className="text-[11px] text-slate-400">{a.lastLoginIp || '从未登录'}</div>
                    </td>
                    <td className="px-4 py-3">{a.roleName}</td>
                    <td className="px-4 py-3">{a.totpEnabled ? '已绑定' : '待绑定'}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${a.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'}`}>
                        {a.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button onClick={() => void resetTotp(a.id)} className="text-blue-600 hover:underline inline-flex items-center gap-0.5">
                        <RotateCcw className="w-3 h-3" /> 重置TOTP
                      </button>
                      <button onClick={() => void toggleStatus(a)} className="text-slate-600 hover:underline">
                        {a.status === 'active' ? '停用' : '启用'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* RBAC Matrix */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/70 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">RBAC 角色权限矩阵</h3>
          <div className="space-y-3">
            {roles.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-200/80 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{r.name}</span>
                  <code className="text-[11px] text-blue-600">{r.id}</code>
                </div>
                <p className="text-slate-500">{r.description}</p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {(r.permissions || []).map((p: string) => (
                    <span key={p} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
