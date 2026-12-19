import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Socket } from 'socket.io-client'
import { useAuth } from '../auth/useAuth'
import { PresenceContext, type PresenceSnapshot } from './presenceStore'

export function PresenceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [socketConnection, setSocketConnection] = useState<Socket | null>(null)
  const [presence, setPresence] = useState<{
    userId: string | null
    statuses: Record<string, PresenceSnapshot>
    connection: 'connecting' | 'connected' | 'disconnected'
  }>({ userId: null, statuses: {}, connection: 'disconnected' })
  const userId = user?.id

  useEffect(() => {
    if (!userId) return

    let socket: Socket | null = null
    let active = true
    const updatePresence = (update: (current: typeof presence) => typeof presence) => {
      setPresence((current) => update(current.userId === userId
        ? current
        : { userId, statuses: {}, connection: 'connecting' }))
    }
    const announceActivity = () => {
      if (document.visibilityState === 'visible' && socket?.connected) socket.emit('presence:activity')
    }
    const onSnapshot = (snapshots: PresenceSnapshot[]) => {
      updatePresence((current) => ({
        ...current,
        statuses: {
          ...current.statuses,
          ...Object.fromEntries(snapshots.map((snapshot) => [snapshot.userId, snapshot])),
        },
      }))
    }
    const onUpdate = (snapshot: PresenceSnapshot) => {
      updatePresence((current) => ({
        ...current,
        statuses: { ...current.statuses, [snapshot.userId]: snapshot },
      }))
    }
    const acknowledgeIncomingMessage = (_message: unknown, acknowledge?: () => void) => {
      acknowledge?.()
    }

    void import('socket.io-client').then(({ io }) => {
      if (!active) return
      socket = io(import.meta.env.VITE_SOCKET_URL || undefined, {
        withCredentials: true,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 500,
        reconnectionDelayMax: 5000,
        timeout: 20000,
      })
      setSocketConnection(socket)
      socket.on('connect', () => {
        updatePresence((current) => ({ ...current, connection: 'connected' }))
        announceActivity()
      })
      socket.on('disconnect', () => updatePresence((current) => ({ ...current, connection: 'disconnected' })))
      socket.on('connect_error', (error) => {
        console.error('Live socket connection failed:', error.message)
        updatePresence((current) => ({ ...current, connection: 'disconnected' }))
      })
      socket.on('presence:snapshot', onSnapshot)
      socket.on('presence:update', onUpdate)
      socket.on('message:new', acknowledgeIncomingMessage)
      window.addEventListener('pointerdown', announceActivity, { passive: true })
      window.addEventListener('keydown', announceActivity)
      window.addEventListener('touchstart', announceActivity, { passive: true })
      document.addEventListener('visibilitychange', announceActivity)
    }).catch((error: unknown) => {
      if (active) {
        console.error('Unable to load live presence connection:', error)
        updatePresence((current) => ({ ...current, connection: 'disconnected' }))
      }
    })

    return () => {
      active = false
      setSocketConnection((current) => current === socket ? null : current)
      window.removeEventListener('pointerdown', announceActivity)
      window.removeEventListener('keydown', announceActivity)
      window.removeEventListener('touchstart', announceActivity)
      document.removeEventListener('visibilitychange', announceActivity)
      socket?.off('message:new', acknowledgeIncomingMessage)
      socket?.disconnect()
    }
  }, [userId])

  const value = useMemo(() => {
    if (!userId) return { statuses: {}, connection: 'disconnected' as const, socket: null }
    if (presence.userId !== userId) return { statuses: {}, connection: 'connecting' as const, socket: socketConnection }
    return { statuses: presence.statuses, connection: presence.connection, socket: socketConnection }
  }, [presence, socketConnection, userId])
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>
}
