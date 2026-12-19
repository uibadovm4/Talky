import { createContext } from 'react'
import type { Socket } from 'socket.io-client'

export type PresenceStatus = 'ONLINE' | 'IDLE' | 'OFFLINE'

export interface PresenceSnapshot {
  userId: string
  status: PresenceStatus
  lastSeen: string | null
}

export interface PresenceContextValue {
  statuses: Record<string, PresenceSnapshot>
  connection: 'connecting' | 'connected' | 'disconnected'
  socket: Socket | null
}

export const PresenceContext = createContext<PresenceContextValue | undefined>(undefined)
