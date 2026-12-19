import type { PresenceStatus } from '../presence/presenceStore'

export type FriendRelationship =
  | 'NONE'
  | 'FRIENDS'
  | 'REQUEST_SENT'
  | 'REQUEST_RECEIVED'
  | 'BLOCKED_BY_YOU'
  | 'BLOCKED_YOU'

export interface DirectoryUser {
  id: string
  username: string
  avatarUrl: string | null
  bio: string
  createdAt: string
  presence: PresenceStatus
  lastSeen: string | null
  relationship?: FriendRelationship
  requestId?: string | null
}

export interface FriendRequestItem {
  id: string
  createdAt: string
  user: DirectoryUser
}
