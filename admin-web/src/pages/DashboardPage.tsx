import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts'
import {
  Activity,
  Cpu,
  Database,
  Star,
  AlertTriangle,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react'
import { apiFetch } from '../api/client'
import { Sparkline } from '../components/charts/Sparkline'

interface BIOverview {
  totalPlayers: number
  dau: number
  mau: number
  newToday: number
  active24h: number
  totalPacks: number
  totalBattles: number
  totalDust: number
  totalFragments: number
  d1RetentionPct: number
  d7RetentionPct: number
  payConvPct: number
  dailySeries: Array<{
    day: string
    newPlayers: number
    active: number
    packs: number
    battles: number
  }>
}

interface SystemMetrics {
  uptimeSec: number
  totalReqs: number
  errorReqs: number
  p50Ms: number
  p95Ms: number
  goroutines: number
  heapAllocMB: number
  sysMemMB: number
  dbSizeBytes: number
  activeSessions: number
  battleRooms: number
  engineHealthy: boolean
  dbHealthy: boolean
}

export function DashboardPage() {
  const [days, setDays] = useState<'7' | '30'>('7')
  const [bi, setBi] = useState<BIOverview | null>(null)
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const [b, m] = await Promise.all([
        apiFetch<BIOverview>(`api/bi/overview?days=${days}`),
        apiFetch<SystemMetrics>('api/bi/metrics'),
      ])
      setBi(b)
      setMetrics(m)
    } catch {
      // handled gracefully
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [days])

  const series = bi?.dailySeries || []
  const activeSpark = series.map((s) => s.active)
  const newSpark = series.map((s) => s.newPlayers)
  const packSpark = series.map((s) => s.packs)
  const battleSpark = series.map((s) => s.battles)

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">运营与系统总览</h2>
          <p className="text-xs text-slate-400 mt-0.5">实时聚合业务核心指标、待办预警与游戏网关健康状态</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 text-xs">
            <button
              onClick={() => setDays('7')}
              className={`px-3 py-1.5 rounded-lg font-medium ${days === '7' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
            >
              近 7 天
            </button>
            <button
              onClick={() => setDays('30')}
              className={`px-3 py-1.5 rounded-lg font-medium ${days === '30' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
            >
              近 30 天
            </button>
          </div>
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </div>

      {/* Reference-style Hero Banner: Cobalt Blue Gradient KPI + White Sparkline Sub-cards */}
      <div className="bg-white rounded-xl border border-slate-200/70 shadow-[0_1px_3px_rgba(15,23,42,0.04)] p-2 grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5 rounded-xl bg-gradient-to-br from-blue-600 via-blue-600 to-indigo-600 text-white p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-blue-100">实时日活玩家 (DAU)</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 text-[11px] font-medium">
              <Star className="w-3 h-3 text-amber-300 fill-amber-300" />
              核心健康
            </span>
          </div>
          <div className="my-3">
            <div className="text-3xl sm:text-4xl font-bold tabular-nums tracking-tight">
              {(bi?.dau ?? 0).toLocaleString()}
            </div>
            <div className="text-xs text-blue-100 mt-1">
              MAU {(bi?.mau ?? 0).toLocaleString()} · 累计注册 {(bi?.totalPlayers ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/15 text-xs">
            <div>
              <div className="text-blue-100/80 text-[11px]">在线会话</div>
              <div className="font-bold tabular-nums text-sm mt-0.5">{metrics?.activeSessions ?? 0}</div>
            </div>
            <div>
              <div className="text-blue-100/80 text-[11px]">对战房间</div>
              <div className="font-bold tabular-nums text-sm mt-0.5">{metrics?.battleRooms ?? 0}</div>
            </div>
            <div>
              <div className="text-blue-100/80 text-[11px]">今日新增</div>
              <div className="font-bold tabular-nums text-sm mt-0.5">+{bi?.newToday ?? 0}</div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 p-2">
          <div className="rounded-xl bg-slate-50/70 border border-slate-100 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">新增创角趋势</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-[11px] font-semibold">
                今日 +{bi?.newToday ?? 0}
              </span>
            </div>
            <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1">
              {(bi?.totalPlayers ?? 0).toLocaleString()}
            </div>
            <Sparkline data={newSpark} color="#2563EB" height={46} className="mt-2" />
          </div>

          <div className="rounded-xl bg-slate-50/70 border border-slate-100 p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500">待办风控与巡检</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-600 border border-amber-200 text-[11px] font-semibold">
                <AlertTriangle className="w-3 h-3" />
                实时监控
              </span>
            </div>
            <div className="mt-2 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Engine 规则内核</span>
                <span className={metrics?.engineHealthy ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>
                  {metrics?.engineHealthy ? '在线正常' : '异常离线'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">5xx 异常请求数</span>
                <span className="font-bold tabular-nums text-slate-900">{metrics?.errorReqs ?? 0}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">API P95 延迟</span>
                <span className="font-bold tabular-nums text-slate-900">{metrics?.p95Ms ?? 0} ms</span>
              </div>
            </div>
            <Link
              to="/social"
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              进入实时风控流 <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* 4-Column Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200/70 p-5">
          <div className="text-xs text-slate-400">次日 / 7日留存率</div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1.5">
            {(bi?.d1RetentionPct ?? 0).toFixed(1)}%
            <span className="text-sm font-medium text-slate-400 ml-1.5">/ {(bi?.d7RetentionPct ?? 0).toFixed(1)}%</span>
          </div>
          <Sparkline data={activeSpark} color="#3B82F6" height={34} className="mt-2" />
        </div>

        <div className="bg-white rounded-xl border border-slate-200/70 p-5">
          <div className="text-xs text-slate-400">商店兑换转化率</div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1.5">
            {(bi?.payConvPct ?? 0).toFixed(1)}%
          </div>
          <div className="text-xs text-emerald-600 font-medium mt-1">活跃经济体</div>
          <Sparkline data={packSpark} color="#10B981" height={28} className="mt-1" />
        </div>

        <div className="bg-white rounded-xl border border-slate-200/70 p-5">
          <div className="text-xs text-slate-400">累计卡包 / 答题对战</div>
          <div className="text-2xl font-bold tabular-nums text-slate-900 mt-1.5">
            {(bi?.totalPacks ?? 0).toLocaleString()}
            <span className="text-sm font-medium text-slate-400 ml-1.5">/ {(bi?.totalBattles ?? 0).toLocaleString()}</span>
          </div>
          <Sparkline data={battleSpark} color="#6366F1" height={34} className="mt-2" />
        </div>

        <div className="bg-white rounded-xl border border-slate-200/70 p-5">
          <div className="text-xs text-slate-400">全服坊巷尘 / 碎片存量</div>
          <div className="text-xl font-bold tabular-nums text-slate-900 mt-1.5 truncate">
            {(bi?.totalDust ?? 0).toLocaleString()}
            <span className="text-xs font-normal text-slate-400 ml-1">尘</span>
          </div>
          <div className="text-sm font-semibold tabular-nums text-amber-600 mt-1">
            {(bi?.totalFragments ?? 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">碎片</span>
          </div>
        </div>
      </div>

      {/* Main Chart + Server Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/70 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">玩家活跃与核心玩法趋势</h3>
              <p className="text-xs text-slate-400">日活跃、新增创角与卡包开启量曲线</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series}>
                <defs>
                  <linearGradient id="cActive" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="cPacks" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Area type="monotone" dataKey="active" name="活跃人数" stroke="#2563EB" strokeWidth={2} fill="url(#cActive)" />
                <Area type="monotone" dataKey="packs" name="卡包发放" stroke="#F59E0B" strokeWidth={2} fill="url(#cPacks)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200/70 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">服务器与数据库看板</h3>
            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 text-[11px] font-medium">
              WAL 单写模式
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50">
              <div className="flex items-center gap-2 text-slate-600">
                <Activity className="w-4 h-4 text-blue-600" />
                <span>接口延迟 P50 / P95</span>
              </div>
              <span className="font-bold tabular-nums text-slate-900">
                {metrics?.p50Ms ?? 0}ms / {metrics?.p95Ms ?? 0}ms
              </span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50">
              <div className="flex items-center gap-2 text-slate-600">
                <Cpu className="w-4 h-4 text-indigo-600" />
                <span>Go 堆内存 / 协程</span>
              </div>
              <span className="font-bold tabular-nums text-slate-900">
                {(metrics?.heapAllocMB ?? 0).toFixed(1)} MB / {metrics?.goroutines ?? 0}
              </span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50">
              <div className="flex items-center gap-2 text-slate-600">
                <Database className="w-4 h-4 text-emerald-600" />
                <span>SQLite 游戏库体积</span>
              </div>
              <span className="font-bold tabular-nums text-slate-900">
                {((metrics?.dbSizeBytes ?? 0) / (1024 * 1024)).toFixed(2)} MB
              </span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50">
              <span className="text-slate-600">累计处理请求</span>
              <span className="font-bold tabular-nums text-slate-900">
                {(metrics?.totalReqs ?? 0).toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
