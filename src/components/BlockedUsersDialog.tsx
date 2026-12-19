import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { apiRequest } from '../services/api'
import type { DirectoryUser } from '../types/friends'
import { FriendCard } from './FriendCard'

interface BlockedUsersDialogProps {
  onClose: () => void
  onUnblock: (user: DirectoryUser) => void
  refreshKey: number
}

export function BlockedUsersDialog({ onClose, onUnblock, refreshKey }: BlockedUsersDialogProps) {
  const [result, setResult] = useState<{ key: number; users?: DirectoryUser[]; error?: string } | null>(null)

  useEffect(() => {
    let active = true
    apiRequest<{ users: DirectoryUser[] }>('/friends/blocked')
      .then((result) => {
        if (active) setResult({ key: refreshKey, users: result.users })
      })
      .catch((requestError: unknown) => {
        if (active) setResult({ key: refreshKey, error: requestError instanceof Error ? requestError.message : 'Engellenen kullanıcılar alınamadı.' })
      })
    return () => { active = false }
  }, [refreshKey])

  const loading = result?.key !== refreshKey
  const users = result?.key === refreshKey ? result.users ?? [] : []
  const error = result?.key === refreshKey ? result.error : ''

  return (
    <div className="dialog-scrim" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className="md-dialog blocked-users-dialog" role="dialog" aria-modal="true" aria-labelledby="blocked-users-title">
        <button type="button" className="icon-button dialog-close" aria-label="Kapat" onClick={onClose}><X size={20} /></button>
        <h2 id="blocked-users-title">Engellenenler</h2>
        <p className="dialog-description">Engelini kaldırdığın kişiler sana arkadaşlık isteği gönderebilir.</p>
        {loading ? <div className="dialog-loading"><span className="spinner" /> Yükleniyor...</div> : null}
        {error && <div className="form-alert" role="alert">{error}</div>}
        {!loading && !error && !users.length && <div className="friends-empty">Engellediğin kullanıcı yok.</div>}
        <div className="friend-card-list">
          {users.map((user) => (
            <FriendCard key={user.id} user={user} variant="blocked" onUnblock={onUnblock} />
          ))}
        </div>
      </section>
    </div>
  )
}
