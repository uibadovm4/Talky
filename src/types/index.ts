export type ThemeMode = 'light' | 'dark'

export type NavKey = 'messages' | 'friends' | 'calls' | 'settings'

export interface Conversation {
  id: string
  peerId: string
  name: string
  initials: string
  preview: string
  time: string | Date
  avatarUrl?: string | null
  lastSeen?: string | Date | null
  unread?: number
  online?: boolean
  presence?: 'ONLINE' | 'IDLE' | 'OFFLINE'
  color: string
}

export interface ChatAttachment {
  id: string
  fileName: string
  mimeType: string
  mediaType: 'image' | 'video' | 'audio' | 'document'
  sizeBytes: number
  durationMs: number | null
  createdAt: string | Date
}

export interface ChatMessage {
  id: string
  conversationId: string
  senderId: string
  body: string
  createdAt: string | Date
  deliveredAt?: string | Date | null
  readAt?: string | Date | null
  attachments: ChatAttachment[]
  outgoing: boolean
}
