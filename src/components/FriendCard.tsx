import { Check, MessageCircle, MoreHorizontal, UserRound, X } from 'lucide-react'
import type { DirectoryUser, FriendRequestItem } from '../types/friends'
import { MemberAvatar } from './MemberAvatar'
import { PresenceLabel } from './PresenceLabel'

interface FriendCardProps {
  user: DirectoryUser
  variant?: 'friend' | 'incoming' | 'outgoing' | 'search' | 'blocked'
  onProfile?: (user: DirectoryUser) => void
  onMessage?: (user: DirectoryUser) => void
  onRequest?: (requestId: string, action: 'accept' | 'reject' | 'cancel') => void
  request?: FriendRequestItem
  onAdd?: (user: DirectoryUser) => void
  onUnblock?: (user: DirectoryUser) => void
}

export function FriendCard({
  user,
  variant = 'friend',
  onProfile,
  onMessage,
  onRequest,
  request,
  onAdd,
  onUnblock,
}: FriendCardProps) {
  return (
    <article className="friend-card">
      {variant === 'blocked' ? (
        <div className="friend-main">
          <MemberAvatar username={user.username} avatarUrl={user.avatarUrl} presence={user.presence} />
          <span className="friend-copy">
            <strong>@{user.username}</strong>
            <span className="friend-bio">{user.bio || 'Hakkımda bilgisi eklenmemiş.'}</span>
          </span>
        </div>
      ) : (
      <button type="button" className="friend-main" onClick={() => onProfile?.(user)} aria-label={`${user.username} profilini görüntüle`}>
        <MemberAvatar username={user.username} avatarUrl={user.avatarUrl} presence={user.presence} />
        <span className="friend-copy">
          <strong>@{user.username}</strong>
          <span className="friend-bio">{user.bio || 'Hakkımda bilgisi eklenmemiş.'}</span>
          <PresenceLabel status={user.presence} lastSeen={user.lastSeen} />
        </span>
      </button>
      )}
      <div className="friend-actions">
        {variant === 'friend' && (
          <>
            <button type="button" className="icon-button friend-action" aria-label={`${user.username} ile sohbet aç`} onClick={() => onMessage?.(user)}>
              <MessageCircle size={19} />
            </button>
            <button type="button" className="icon-button friend-action" aria-label={`${user.username} profilini aç`} onClick={() => onProfile?.(user)}>
              <MoreHorizontal size={20} />
            </button>
          </>
        )}
        {variant === 'incoming' && (
          <>
            <button type="button" className="icon-button accept-action" aria-label={`${user.username} isteğini kabul et`} onClick={() => request && onRequest?.(request.id, 'accept')}><Check size={19} /></button>
            <button type="button" className="icon-button reject-action" aria-label={`${user.username} isteğini reddet`} onClick={() => request && onRequest?.(request.id, 'reject')}><X size={19} /></button>
          </>
        )}
        {variant === 'outgoing' && (
          <button type="button" className="outlined-button compact-button" onClick={() => request && onRequest?.(request.id, 'cancel')}>İsteği iptal et</button>
        )}
        {variant === 'search' && (
          <>
            {user.relationship !== 'BLOCKED_BY_YOU' && (
              <button type="button" className="icon-button friend-action" aria-label={`${user.username} ile mesajlaş`} onClick={() => onMessage?.(user)}>
                <MessageCircle size={19} />
              </button>
            )}
            <button
              type="button"
              className={user.relationship === 'REQUEST_SENT' ? 'outlined-button compact-button' : 'primary-button compact-button'}
              onClick={() => user.relationship === 'REQUEST_SENT' && user.requestId
                ? onRequest?.(user.requestId, 'cancel')
                : onAdd?.(user)}
              disabled={user.relationship === 'FRIENDS' || user.relationship === 'REQUEST_RECEIVED' || user.relationship === 'BLOCKED_BY_YOU'}
            >
              {user.relationship === 'FRIENDS' ? 'Arkadaşsınız' : user.relationship === 'REQUEST_SENT' ? 'İsteği iptal et' : user.relationship === 'REQUEST_RECEIVED' ? 'Gelen istek' : user.relationship === 'BLOCKED_BY_YOU' ? 'Engellendi' : 'Ekle'}
            </button>
          </>
        )}
        {variant === 'blocked' && (
          <button type="button" className="outlined-button compact-button" onClick={() => onUnblock?.(user)}>Engeli kaldır</button>
        )}
        {variant !== 'friend' && variant !== 'search' && variant !== 'blocked' && (
          <button type="button" className="icon-button friend-action profile-action" aria-label={`${user.username} profilini görüntüle`} onClick={() => onProfile?.(user)}>
            <UserRound size={19} />
          </button>
        )}
      </div>
    </article>
  )
}
