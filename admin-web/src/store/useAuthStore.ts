import { create } from 'zustand'
import { apiFetch, setCsrfToken } from '../api/client'

export interface AdminProfile {
  id: string
  username: string
  displayName: string
  roleId: string
  roleName: string
  permissions: string[]
  totpEnabled: boolean
  lastLoginAt: number
  lastLoginIp: string
}

interface AuthState {
  admin: AdminProfile | null
  loading: boolean
  checked: boolean
  fetchMe: () => Promise<void>
  setSession: (admin: AdminProfile, csrf: string) => void
  logout: () => Promise<void>
  hasPerm: (perm: string) => boolean
}

export const useAuthStore = create<AuthState>((set, get) => ({
  admin: null,
  loading: false,
  checked: false,
  fetchMe: async () => {
    set({ loading: true })
    try {
      const res = await apiFetch<{ admin: AdminProfile; csrfToken: string }>('api/auth/me')
      setCsrfToken(res.csrfToken)
      set({ admin: res.admin, loading: false, checked: true })
    } catch {
      set({ admin: null, loading: false, checked: true })
    }
  },
  setSession: (admin, csrf) => {
    setCsrfToken(csrf)
    set({ admin, checked: true })
  },
  logout: async () => {
    try {
      await apiFetch('api/auth/logout', { method: 'POST' })
    } catch {
      // ignore
    }
    setCsrfToken('')
    set({ admin: null })
  },
  hasPerm: (perm: string) => {
    const perms = get().admin?.permissions || []
    return perms.includes('*') || perms.includes(perm)
  },
}))
