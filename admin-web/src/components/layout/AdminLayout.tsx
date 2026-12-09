import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Users,
  Sliders,
  Mail,
  MessageSquareWarning,
  Server,
  Database,
  ShieldCheck,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Menu,
  X,
  Search,
  MoreHorizontal,
} from 'lucide-react'
import { useAuthStore } from '../../store/useAuthStore'

interface NavItem {
  to: string
  label: string
  icon: any
  perm?: string
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: '工作台概览', icon: LayoutDashboard, perm: 'bi:read' },
  { to: '/players', label: '玩家管理', icon: Users, perm: 'player:read' },
  { to: '/liveops', label: '热更与配置', icon: Sliders, perm: 'liveops:read' },
  { to: '/mail', label: '邮件与补发', icon: Mail, perm: 'mail:read' },
  { to: '/social', label: '社交与风控', icon: MessageSquareWarning, perm: 'social:read' },
  { to: '/realms', label: '区服与滚服', icon: Server, perm: 'realm:read' },
  { to: '/system', label: '日志与数据库', icon: Database, perm: 'logs:read' },
  { to: '/security', label: '权限与安全', icon: ShieldCheck, perm: 'security:manage' },
]

export function AdminLayout() {
  const { admin, logout, hasPerm } = useAuthStore()
  const [collapsed, setCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [quickSearch, setQuickSearch] = useState('')
  const navigate = useNavigate()

  const visibleItems = NAV_ITEMS.filter((item) => !item.perm || hasPerm(item.perm))
  const bottomItems = visibleItems.slice(0, 4)

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const q = quickSearch.trim()
    if (!q) return
    navigate(`/players?q=${encodeURIComponent(q)}`)
    setQuickSearch('')
  }

  return (
    <div className="min-h-screen bg-slate-100/80 text-slate-900 flex">
      {/* Desktop / Landscape Fixed Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-white border-r border-slate-200/80 transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[228px]'
        } sticky top-0 h-screen`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-100">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-bold text-sm flex items-center justify-center shrink-0 shadow-sm">
              GM
            </div>
            {!collapsed && (
              <div className="truncate">
                <div className="text-sm font-bold text-slate-900 leading-tight">FZ Poket</div>
                <div className="text-[11px] text-slate-400">运营管理工作台</div>
              </div>
            )}
          </div>
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            title={collapsed ? '展开导航' : '收起导航'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {visibleItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-600'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`
                }
                title={collapsed ? item.label : undefined}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            )
          })}
        </nav>

        <div className="p-3 border-t border-slate-100">
          {!collapsed && admin && (
            <div className="mb-2 px-2 py-1.5 rounded-xl bg-slate-50 border border-slate-200/60">
              <div className="text-xs font-semibold text-slate-800 truncate">{admin.username}</div>
              <div className="text-[11px] text-blue-600 font-medium">{admin.roleName}</div>
            </div>
          )}
          <button
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>安全退出</span>}
          </button>
        </div>
      </aside>

      {/* Portrait Drawer Menu */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setDrawerOpen(false)} />
          <div className="relative w-64 max-w-[80vw] bg-white h-full shadow-xl flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-600 text-white font-bold text-xs flex items-center justify-center">
                  GM
                </div>
                <span className="font-bold text-sm">FZ Poket 后台</span>
              </div>
              <button onClick={() => setDrawerOpen(false)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleItems.map((item) => {
                const Icon = item.icon
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                        isActive ? 'bg-blue-50 text-blue-600' : 'text-slate-600'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </NavLink>
                )
              })}
            </nav>
            <div className="p-3 border-t border-slate-100">
              <button
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-rose-50 text-rose-600 text-sm font-medium"
              >
                <LogOut className="w-4 h-4" />
                退出登录
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
        {/* Top Utility Header */}
        <header className="h-14 bg-white/95 backdrop-blur border-b border-slate-200/80 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="打开菜单"
            >
              <Menu className="w-5 h-5" />
            </button>
            <form onSubmit={handleSearch} className="relative max-w-sm w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="输入玩家 UID / 昵称快速定位客诉..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-100/80 border border-slate-200/60 text-xs sm:text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </form>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-xs font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              MFA 已保护
            </span>
            {admin && (
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-slate-100/90 text-xs">
                <span className="font-semibold text-slate-800">{admin.displayName || admin.username}</span>
                <span className="hidden sm:inline px-1.5 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-medium">
                  {admin.roleName}
                </span>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Portrait Bottom Quick Tab Bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 flex items-center justify-around h-14 px-1">
        {bottomItems.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium ${
                  isActive ? 'text-blue-600' : 'text-slate-500'
                }`
              }
            >
              <Icon className="w-4 h-4" />
              <span>{item.label.slice(0, 4)}</span>
            </NavLink>
          )
        })}
        <button
          onClick={() => setDrawerOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium text-slate-500"
        >
          <MoreHorizontal className="w-4 h-4" />
          <span>更多</span>
        </button>
      </nav>
    </div>
  )
}
