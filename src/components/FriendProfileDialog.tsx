import { useEffect, useState } from 'react'
import { Ban, Check, MessageCircle, Phone, UserMinus, UserPlus, Video, X } from 'lucide-react'
import { apiRequest } from '../services/api'
import type { DirectoryUser, FriendRelationship } from '../types/friends'
import { MemberAvatar } from './MemberAvatar'
import { PresenceLabel } from './PresenceLabel'

interface ProfileDetails extends DirectoryUser {
  relationship: FriendRelationship
  requestId: string | null
}

interface FriendProfileDialogProps {
  userId: string
  onClose: () => void
  onAction: (action: 'add' | 'cancel' | 'accept' | 'reject' | 'remove' | 'block' | 'unblock' | 'message' | 'audio-call' | 'video-call', user: ProfileDetails) => void
}

export function FriendProfileDialog({ userId, onClose, onAction }: FriendProfileDialogProps) {
  const [user, setUser] = useState<ProfileDetails | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    apiRequest<{ user: ProfileDetails }>(`/users/${encodeURIComponent(userId)}`)
      .then((result) => {
        if (active) setUser(result.user)
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Profil alınamadı.')
      })
    return () => { active = false }
  }, [userId])

  const act = (action: Parameters<FriendProfileDialogProps['onAction']>[0]) => {
    if (user) onAction(action, user)
  }

  return (
    <div className="dialog-scrim" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="md-dialog friend-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="friend-profile-title">
        <button type="button" className="icon-button dialog-close" aria-label="Kapat" onClick={onClose}><X size={20} /></button>
        {error ? (
          <div className="form-alert" role="alert">{error}</div>
        ) : !user ? (
          <div className="dialog-loading"><span className="spinner" /> Profil yükleniyor...</div>
        ) : (
          <>
            <div className="friend-profile-cover" />
            <MemberAvatar username={user.username} avatarUrl={user.avatarUrl} presence={user.presence} size="large" />
            <h2 id="friend-profile-title">@{user.username}</h2>
            <PresenceLabel status={user.presence} lastSeen={user.lastSeen} />
            <p className="friend-profile-bio">{user.bio || 'Hakkımda bilgisi eklenmemiş.'}</p>
            <p className="friend-profile-joined">Talky’ye katılma: {new Date(user.createdAt).toLocaleDateString('tr-TR')}</p>
            <div className="friend-profile-actions">
              {user.relationship === 'NONE' && (
                <button type="button" className="primary-button" onClick={() => act('add')}><UserPlus size={18} /> Arkadaş ekle</button>
              )}
              {user.relationship === 'REQUEST_SENT' && (
                <button type="button" className="outlined-button" onClick={() => act('cancel')}><X size={18} /> İsteği iptal et</button>
              )}
              {user.relationship === 'REQUEST_RECEIVED' && (
                <>
                  <button type="button" className="primary-button" onClick={() => act('accept')}><Check size={18} /> Kabul et</button>
                  <button type="button" className="outlined-button" onClick={() => act('reject')}><X size={18} /> Reddet</button>
                </>
              )}
              {user.relationship === 'FRIENDS' && (
                <>
                  <button type="button" className="outlined-button" onClick={() => act('audio-call')}><Phone size={18} /> Sesli ara</button>
                  <button type="button" className="outlined-button" onClick={() => act('video-call')}><Video size={18} /> Görüntülü ara</button>
                  <button type="button" className="outlined-button" onClick={() => act('remove')}><UserMinus size={18} /> Arkadaşlıktan çıkar</button>
                </>
              )}
              {user.relationship !== 'BLOCKED_BY_YOU' && (
                <button type="button" className="primary-button" onClick={() => act('message')}><MessageCircle size={18} /> Mesaj gönder</button>
              )}
              {user.relationship === 'BLOCKED_BY_YOU' && (
                <button type="button" className="outlined-button" onClick={() => act('unblock')}><Ban size={18} /> Engeli kaldır</button>
              )}
              {user.relationship !== 'BLOCKED_BY_YOU' && (
                <button type="button" className="text-button danger-text" onClick={() => act('block')}><Ban size={18} /> Kullanıcıyı engelle</button>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
