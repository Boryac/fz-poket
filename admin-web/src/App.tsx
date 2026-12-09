import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuthStore } from './store/useAuthStore'
import { AdminLayout } from './components/layout/AdminLayout'
import { LoginPage } from './pages/LoginPage'
import { DashboardPage } from './pages/DashboardPage'
import { PlayersPage } from './pages/PlayersPage'
import { LiveOpsPage } from './pages/LiveOpsPage'
import { MailPage } from './pages/MailPage'
import { SocialPage } from './pages/SocialPage'
import { RealmsPage } from './pages/RealmsPage'
import { SystemPage } from './pages/SystemPage'
import { SecurityPage } from './pages/SecurityPage'

function ProtectedApp() {
  const { admin, checked, fetchMe } = useAuthStore()

  useEffect(() => {
    if (!checked) {
      void fetchMe()
    }
  }, [checked, fetchMe])

  if (!checked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 text-slate-500 text-sm">
        正在校验安全会话...
      </div>
    )
  }

  if (!admin) {
    return <Navigate to="/login" replace />
  }

  return <AdminLayout />
}

export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedApp />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/players" element={<PlayersPage />} />
          <Route path="/liveops" element={<LiveOpsPage />} />
          <Route path="/mail" element={<MailPage />} />
          <Route path="/social" element={<SocialPage />} />
          <Route path="/realms" element={<RealmsPage />} />
          <Route path="/system" element={<SystemPage />} />
          <Route path="/security" element={<SecurityPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </HashRouter>
  )
}
