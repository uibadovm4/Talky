import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ban, Search, UserPlus, Users } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { apiRequest, jsonBody } from '../services/api'
import { useDebounce } from '../hooks/useDebounce'
import { usePresence } from '../presence/usePresence'
import { useToast } from '../components/useToast'
import { FriendCard } from '../components/FriendCard'
import { FriendProfileDialog } from '../components/FriendProfileDialog'
import { BlockedUsersDialog } from '../components/BlockedUsersDialog'
import { ConfirmDialog } from '../components/ConfirmDialog'
import type { DirectoryUser, FriendRequestItem } from '../types/friends'
import { useCall } from '../calls/useCall'
import type { CallKind } from '../calls/callStore'

type FriendsTab = 'all' | 'online' | 'incoming' | 'outgoing'
type Confirmation = { action: 'remove' | 'block'; user: DirectoryUser }

const tabs: { id: FriendsTab; label: string }[] = [
  { id: 'all', label: 'Tüm arkadaşlar' },
  { id: 'online', label: 'Çevrimiçi' },
  { id: 'incoming', label: 'Gelen istekler' },
  { id: 'outgoing', label: 'Gönderilenler' },
]

export function FriendsPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { startCall } = useCall()
  const { statuses, connection } = usePresence()
  const [tab, setTab] = useState<FriendsTab>('all')
  const [discoveryQuery, setDiscoveryQuery] = useState('')
  const debouncedQuery = useDebounce(discoveryQuery.trim(), 300)
  const [friendQuery, setFriendQuery] = useState('')
  const [friends, setFriends] = useState<DirectoryUser[]>([])
  const [incoming, setIncoming] = useState<FriendRequestItem[]>([])
  const [outgoing, setOutgoing] = useState<FriendRequestItem[]>([])
  const [searchResults, setSearchResults] = useState<DirectoryUser[]>([])
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [listError, setListError] = useState('')
  const [searchError, setSearchError] = useState('')
  const [revision, setRevision] = useState(0)
  const [profileUserId, setProfileUserId] = useState<string | null>(null)
  const [blockedDialog, setBlockedDialog] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => {
    setLoading(true)
    setListError('')
    if (discoveryQuery.trim().length >= 2) setSearching(true)
    setRevision((value) => value + 1)
  }, [discoveryQuery])

  useEffect(() => {
    let active = true
    const path = tab === 'incoming'
      ? '/friends/requests/incoming'
      : tab === 'outgoing'
        ? '/friends/requests/outgoing'
        : '/friends'

    apiRequest<{ friends?: DirectoryUser[]; requests?: FriendRequestItem[] }>(path)
      .then((result) => {
        if (!active) return
        if (tab === 'incoming') setIncoming(result.requests ?? [])
        else if (tab === 'outgoing') setOutgoing(result.requests ?? [])
        else setFriends(result.friends ?? [])
      })
      .catch((error: unknown) => {
        if (active) setListError(error instanceof Error ? error.message : 'Arkadaş bilgileri alınamadı.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [tab, revision])

  useEffect(() => {
    if (debouncedQuery.length < 2) {
      return
    }

    const controller = new AbortController()
    apiRequest<{ users: DirectoryUser[] }>(`/friends/search?q=${encodeURIComponent(debouncedQuery)}`, {
      signal: controller.signal,
    })
      .then((result) => setSearchResults(result.users))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setSearchError(error instanceof Error ? error.message : 'Kullanıcılar aranamadı.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearching(false)
      })
    return () => controller.abort()
  }, [debouncedQuery, revision])

  const withLivePresence = useCallback((user: DirectoryUser): DirectoryUser => {
    const current = statuses[user.id]
    return current
      ? { ...user, presence: current.status, lastSeen: current.lastSeen }
      : user
  }, [statuses])

  const liveFriends = useMemo(() => friends.map(withLivePresence), [friends, withLivePresence])
  const liveResults = useMemo(() => searchResults.map(withLivePresence), [searchResults, withLivePresence])
  const visibleFriends = useMemo(() => liveFriends.filter((friend) => {
    const matchesText = friend.username.toLocaleLowerCase('tr').includes(friendQuery.trim().toLocaleLowerCase('tr'))
    return matchesText && (tab !== 'online' || friend.presence === 'ONLINE')
  }), [liveFriends, friendQuery, tab])

  const showError = (error: unknown, fallback: string) => {
    showToast(error instanceof Error ? error.message : fallback, 'error')
  }

  const sendRequest = async (user: DirectoryUser) => {
    try {
      await apiRequest('/friends/requests', { method: 'POST', body: jsonBody({ userId: user.id }) })
      showToast(`@${user.username} için arkadaşlık isteği gönderildi.`)
      refresh()
      return true
    } catch (error) {
      showError(error, 'Arkadaşlık isteği gönderilemedi.')
      return false
    }
  }

  const updateRequest = async (requestId: string, action: 'accept' | 'reject' | 'cancel') => {
    try {
      if (action === 'cancel') {
        await apiRequest(`/friends/requests/${encodeURIComponent(requestId)}`, { method: 'DELETE' })
      } else {
        await apiRequest(`/friends/requests/${encodeURIComponent(requestId)}/${action}`, { method: 'POST' })
      }
      showToast(action === 'accept' ? 'Arkadaşlık isteği kabul edildi.' : action === 'reject' ? 'Arkadaşlık isteği reddedildi.' : 'Arkadaşlık isteği iptal edildi.')
      refresh()
      if (profileUserId) setProfileUserId(null)
    } catch (error) {
      showError(error, 'Arkadaşlık isteği güncellenemedi.')
    }
  }

  const handleProfileAction = async (
    action: 'add' | 'cancel' | 'accept' | 'reject' | 'remove' | 'block' | 'unblock' | 'message' | 'audio-call' | 'video-call',
    user: DirectoryUser,
  ) => {
    if (action === 'add') {
      if (await sendRequest(user)) setProfileUserId(null)
      return
    }
    if (action === 'cancel' && user.requestId) {
      await updateRequest(user.requestId, 'cancel')
      return
    }
    if ((action === 'accept' || action === 'reject') && user.requestId) {
      await updateRequest(user.requestId, action)
      return
    }
    if (action === 'remove' || action === 'block') {
      setConfirmation({ action, user })
      return
    }
    if (action === 'unblock') {
      try {
        await apiRequest(`/friends/blocked/${encodeURIComponent(user.id)}`, { method: 'DELETE' })
        showToast(`@${user.username} engelini kaldırdın.`)
        setProfileUserId(null)
        refresh()
      } catch (error) {
        showError(error, 'Engel kaldırılamadı.')
      }
      return
    }
    if (action === 'message') openChat(user)
    if (action === 'audio-call' || action === 'video-call') {
      const kind: CallKind = action === 'audio-call' ? 'audio' : 'video'
      void startCall({ id: user.id, username: user.username, avatarUrl: user.avatarUrl }, kind)
    }
  }

  const openChat = (user: DirectoryUser) => {
    navigate('/', {
      state: {
        openChat: {
          peerId: user.id,
          name: user.username,
          initials: user.username.slice(0, 2).toUpperCase(),
          preview: '',
          time: new Date().toISOString(),
          avatarUrl: user.avatarUrl,
          online: user.presence === 'ONLINE',
          presence: user.presence,
          color: '#d9c5ff',
        },
      },
    })
  }

  const confirmRelationshipAction = async () => {
    if (!confirmation) return
    setBusy(true)
    try {
      const { action, user } = confirmation
      if (action === 'remove') {
        await apiRequest(`/friends/${encodeURIComponent(user.id)}`, { method: 'DELETE' })
        showToast(`@${user.username} arkadaş listesinden çıkarıldı.`)
      } else {
        await apiRequest(`/friends/blocked/${encodeURIComponent(user.id)}`, { method: 'POST' })
        showToast(`@${user.username} engellendi.`)
      }
      setConfirmation(null)
      setProfileUserId(null)
      refresh()
    } catch (error) {
      showError(error, 'İşlem tamamlanamadı.')
    } finally {
      setBusy(false)
    }
  }

  const unblockUser = async (user: DirectoryUser) => {
    try {
      await apiRequest(`/friends/blocked/${encodeURIComponent(user.id)}`, { method: 'DELETE' })
      showToast(`@${user.username} engeli kaldırıldı.`)
      refresh()
    } catch (error) {
      showError(error, 'Engel kaldırılamadı.')
    }
  }

  return (
    <main className="friends-page">
      <div className="friends-container">
        <header className="friends-header">
          <div>
            <p className="eyebrow">Talky topluluğu</p>
            <h1>Arkadaşlar</h1>
            <p className="friends-subtitle">Tanıdığın kişileri bul, bağlantıda kal.</p>
          </div>
          <button type="button" className="outlined-button blocked-open-button" onClick={() => setBlockedDialog(true)}>
            <Ban size={18} /> Engellenenler
          </button>
        </header>

        <section className="discovery-card">
          <div className="discovery-heading">
            <div className="discovery-icon"><UserPlus size={21} /></div>
            <div><h2>Talky’de birini bul</h2><p>Kullanıcı adına göre ara</p></div>
          </div>
          <label className="discovery-search">
            <Search size={20} aria-hidden="true" />
            <input
              value={discoveryQuery}
                      onChange={(event) => {
                        const value = event.target.value
                        setDiscoveryQuery(value)
                        setSearchError('')
                        setSearching(value.trim().length >= 2)
                        if (value.trim().length < 2) setSearchResults([])
                      }}
              placeholder="Kullanıcı adı ara"
              aria-label="Kullanıcı adıyla ara"
              maxLength={24}
            />
            {searching && <span className="spinner" aria-label="Aranıyor" />}
          </label>
          {searchError && <p className="inline-error" role="alert">{searchError}</p>}
          {discoveryQuery.trim().length > 0 && discoveryQuery.trim().length < 2 && (
            <p className="field-hint">Aramak için en az 2 karakter yaz.</p>
          )}
          {debouncedQuery.length >= 2 && discoveryQuery.trim() === debouncedQuery && (
            <div className="discovery-results">
              {liveResults.map((user) => (
                <FriendCard
                  key={user.id}
                  user={user}
                  variant="search"
                  onProfile={(selectedUser) => setProfileUserId(selectedUser.id)}
                  onMessage={openChat}
                  onAdd={sendRequest}
                  onRequest={updateRequest}
                />
              ))}
              {!searching && !searchError && liveResults.length === 0 && (
                <div className="friends-empty compact-empty">Bu kullanıcı adına uygun bir hesap bulunamadı.</div>
              )}
            </div>
          )}
        </section>

        <section className="friends-list-section">
          <div className="friends-section-heading">
            <div><h2><Users size={20} /> Bağlantıların</h2><span>{tab === 'all' ? `${visibleFriends.length} arkadaş` : tabs.find((item) => item.id === tab)?.label}</span></div>
          </div>
          <div className="friends-tabs" role="tablist" aria-label="Arkadaş kategorileri">
            {tabs.map((item) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                key={item.id}
                className={`friends-tab${tab === item.id ? ' active' : ''}`}
                onClick={() => {
                  setLoading(true)
                  setListError('')
                  setTab(item.id)
                }}
              >
                {item.label}
                {item.id === 'incoming' && incoming.length > 0 && <span className="tab-count">{incoming.length}</span>}
              </button>
            ))}
          </div>

          {(tab === 'all' || tab === 'online') && (
            <label className="friends-filter">
              <Search size={17} aria-hidden="true" />
              <input value={friendQuery} onChange={(event) => setFriendQuery(event.target.value)} placeholder="Arkadaşlarında ara" aria-label="Arkadaş listesinde ara" />
            </label>
          )}

          {connection !== 'connected' && (
            <div className="presence-notice" role="status">Canlı çevrimiçi durumu için bağlantı kuruluyor. Son bilinen durumlar gösteriliyor.</div>
          )}
          {listError && <div className="form-alert friend-list-error" role="alert">{listError}<button type="button" className="text-button" onClick={refresh}>Yeniden dene</button></div>}
          {loading && <div className="friends-loading"><span className="spinner" /> Arkadaşların yükleniyor...</div>}

          {!loading && !listError && (
            <div className="friend-card-list">
              {(tab === 'all' || tab === 'online') && visibleFriends.map((user) => (
                <FriendCard key={user.id} user={user} onProfile={(selectedUser) => setProfileUserId(selectedUser.id)} onMessage={openChat} />
              ))}
              {tab === 'incoming' && incoming.map((request) => (
                <FriendCard
                  key={request.id}
                  user={withLivePresence(request.user)}
                  request={request}
                  variant="incoming"
                  onProfile={(selectedUser) => setProfileUserId(selectedUser.id)}
                  onRequest={updateRequest}
                />
              ))}
              {tab === 'outgoing' && outgoing.map((request) => (
                <FriendCard
                  key={request.id}
                  user={withLivePresence(request.user)}
                  request={request}
                  variant="outgoing"
                  onProfile={(selectedUser) => setProfileUserId(selectedUser.id)}
                  onRequest={updateRequest}
                />
              ))}
              {tab === 'online' && !visibleFriends.length && <div className="friends-empty"><span className="empty-status-dot" /> Şu anda çevrimiçi arkadaşın yok.</div>}
              {tab === 'all' && !visibleFriends.length && <div className="friends-empty">Henüz arkadaşın yok. Yukarıdan bir kullanıcı ara.</div>}
              {tab === 'incoming' && !incoming.length && <div className="friends-empty">Bekleyen arkadaşlık isteğin yok.</div>}
              {tab === 'outgoing' && !outgoing.length && <div className="friends-empty">Gönderilmiş bekleyen isteğin yok.</div>}
            </div>
          )}
        </section>
      </div>

      {profileUserId && (
        <FriendProfileDialog
          userId={profileUserId}
          onClose={() => setProfileUserId(null)}
          onAction={(action, user) => void handleProfileAction(action, user)}
        />
      )}
      {blockedDialog && (
        <BlockedUsersDialog
          onClose={() => setBlockedDialog(false)}
          onUnblock={(user) => void unblockUser(user)}
          refreshKey={revision}
        />
      )}
      {confirmation && (
        <ConfirmDialog
          title={confirmation.action === 'block' ? `@${confirmation.user.username} engellensin mi?` : `@${confirmation.user.username} arkadaşlıktan çıkarılsın mı?`}
          message={confirmation.action === 'block'
            ? 'Bu kullanıcı sana istek gönderemez ve mevcut arkadaşlık kaldırılır. Daha sonra engeli kaldırabilirsin.'
            : 'Bu kullanıcı arkadaş listesinden kaldırılacak. Daha sonra yeniden istek gönderebilirsiniz.'}
          confirmLabel={confirmation.action === 'block' ? 'Engelle' : 'Arkadaşlıktan çıkar'}
          danger
          busy={busy}
          onCancel={() => setConfirmation(null)}
          onConfirm={() => void confirmRelationshipAction()}
        />
      )}
    </main>
  )
}
