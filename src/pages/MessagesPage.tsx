import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useCall } from '../calls/useCall'
import type { CallKind } from '../calls/callStore'
import { ChatView } from '../components/ChatView'
import { ConversationList } from '../components/ConversationList'
import { EmptyChat } from '../components/EmptyChat'
import { useToast } from '../components/useToast'
import { apiRequest, jsonBody } from '../services/api'
import { usePresence } from '../presence/usePresence'
import type { Conversation } from '../types'

export function MessagesPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const openChat = (location.state as { openChat?: Partial<Conversation> & { peerId?: string } } | null)?.openChat
  const peerId = openChat?.peerId
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selection, setSelection] = useState<{ locationKey: string; conversation: Conversation | null } | null>(null)
  const selected = selection?.locationKey === location.key ? selection.conversation : null
  const { startCall } = useCall()
  const { socket, statuses } = usePresence()
  const { showToast } = useToast()

  const refreshConversations = useCallback(async () => {
    try {
      const result = await apiRequest<{ conversations: Conversation[] }>('/conversations')
      setConversations(result.conversations)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Sohbetler yüklenemedi.', 'error')
    }
  }, [showToast])

  useEffect(() => {
    let active = true
    apiRequest<{ conversations: Conversation[] }>('/conversations')
      .then((result) => {
        if (active) setConversations(result.conversations)
      })
      .catch((error: unknown) => {
        if (active) showToast(error instanceof Error ? error.message : 'Sohbetler yüklenemedi.', 'error')
      })
    return () => { active = false }
  }, [showToast])

  useEffect(() => {
    if (!socket) return
    const refreshAfterReconnect = () => { void refreshConversations() }
    socket.on('message:new', refreshConversations)
    socket.on('connect', refreshAfterReconnect)
    return () => {
      socket.off('message:new', refreshConversations)
      socket.off('connect', refreshAfterReconnect)
    }
  }, [refreshConversations, socket])

  useEffect(() => {
    let active = true
    if (!peerId) return () => { active = false }

    void apiRequest<{ conversation: { id: string } }>('/conversations/direct', {
      method: 'POST',
      body: jsonBody({ userId: peerId }),
    }).then(({ conversation }) => {
      if (!active) return
      setSelection({
        locationKey: location.key,
        conversation: {
          id: conversation.id,
          peerId,
          name: openChat.name ?? 'Sohbet',
          initials: openChat.initials ?? 'TA',
          preview: '',
          time: new Date().toISOString(),
          avatarUrl: openChat.avatarUrl ?? null,
          presence: openChat.presence ?? 'OFFLINE',
          online: openChat.online ?? false,
          color: openChat.color ?? '#d9c5ff',
        },
      })
      void refreshConversations()
    }).catch((error: unknown) => {
      if (active) showToast(error instanceof Error ? error.message : 'Sohbet açılamadı.', 'error')
    })

    return () => { active = false }
  }, [location.key, openChat, peerId, refreshConversations, showToast])

  const liveConversations = conversations.map((conversation) => {
    const presence = statuses[conversation.peerId]?.status
    return presence ? { ...conversation, presence, online: presence === 'ONLINE' } : conversation
  })
  const liveSelected = selected && statuses[selected.peerId]
    ? {
      ...selected,
      presence: statuses[selected.peerId].status,
      online: statuses[selected.peerId].status === 'ONLINE',
    }
    : selected

  const callFriend = (kind: CallKind) => {
    if (!liveSelected) return
    void startCall({ id: liveSelected.peerId, username: liveSelected.name, avatarUrl: liveSelected.avatarUrl }, kind)
  }

  return (
    <main className={`messages-layout${liveSelected ? ' chat-active' : ''}`}>
      <ConversationList
        conversations={liveConversations}
        selectedId={liveSelected?.id ?? null}
        onSelect={(conversation) => setSelection({ locationKey: location.key, conversation })}
        onNewMessage={() => navigate('/friends')}
      />
      {liveSelected ? (
        <ChatView
          key={liveSelected.id}
          conversation={liveSelected}
          onBack={() => setSelection({ locationKey: location.key, conversation: null })}
          onStartCall={callFriend}
          onMessageSent={() => { void refreshConversations() }}
          canCall={/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(liveSelected.id)}
        />
      ) : (
        <EmptyChat />
      )}
    </main>
  )
}
