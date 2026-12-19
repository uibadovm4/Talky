import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { apiRequest, jsonBody } from '../services/api'
import type { AuthUser } from '../types/auth'
import { AuthContext } from './authStore'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refreshUser = useCallback(async () => {
    try {
      const result = await apiRequest<{ user: AuthUser }>('/auth/me')
      setUser(result.user)
      setError(null)
    } catch (requestError) {
      if (requestError instanceof Error && 'status' in requestError && requestError.status === 401) {
        setUser(null)
        setError(null)
        return
      }
      const message = requestError instanceof Error ? requestError.message : 'Oturum bilgisi alınamadı.'
      setError(message)
      throw requestError
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    apiRequest<{ user: AuthUser }>('/auth/me').then((result) => {
      if (!active) return
      setUser(result.user)
      setError(null)
    }).catch((requestError: unknown) => {
      if (!active) return
      if (requestError instanceof Error && 'status' in requestError && requestError.status === 401) {
        setUser(null)
        setError(null)
      } else {
        setError(requestError instanceof Error ? requestError.message : 'Oturum bilgisi alınamadı.')
      }
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!user) return
    const timer = window.setInterval(() => {
      void refreshUser().catch(() => undefined)
    }, 15 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [user, refreshUser])

  const login = useCallback(async (email: string, password: string, remember: boolean) => {
    const result = await apiRequest<{ user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: jsonBody({ email, password, remember }),
    })
    setUser(result.user)
    setError(null)
  }, [])

  const register = useCallback(async (email: string, username: string, password: string, passwordConfirmation: string) => {
    const result = await apiRequest<{ user: AuthUser }>('/auth/register', {
      method: 'POST',
      body: jsonBody({ email, username, password, passwordConfirmation }),
    })
    setUser(result.user)
    setError(null)
  }, [])

  const logout = useCallback(async () => {
    await apiRequest<void>('/auth/logout', { method: 'POST' })
    setUser(null)
  }, [])

  const value = useMemo(() => ({ user, loading, error, login, register, refreshUser, logout }), [
    user, loading, error, login, register, refreshUser, logout,
  ])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
