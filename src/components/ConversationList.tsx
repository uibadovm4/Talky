import { Search, SquarePen } from 'lucide-react'
import { useState } from 'react'
import type { Conversation } from '../types'

interface ConversationListProps {
  conversations: Conversation[]
  selectedId: string | null
  onSelect: (conversation: Conversation) => void
  onNewMessage: () => void
}

function formatConversationTime(value: Conversation['time']) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
}

export function ConversationList({ conversations, selectedId, onSelect, onNewMessage }: ConversationListProps) {
  const [query, setQuery] = useState('')
  const filtered = conversations.filter((conversation) =>
    `${conversation.name} ${conversation.preview}`.toLocaleLowerCase('tr-TR').includes(query.toLocaleLowerCase('tr-TR')))

  return (
    <aside className="conversation-panel" aria-label="Konuşmalar">
      <header className="conversation-header">
        <div>
          <p className="eyebrow">Talky</p>
          <h1>Mesajlar</h1>
        </div>
        <button type="button" className="icon-button filled-tonal" aria-label="Yeni mesaj" onClick={onNewMessage}>
          <SquarePen size={20} />
        </button>
      </header>

      <label className="search-field">
        <Search size={18} aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Konuşmalarda ara" aria-label="Konuşmalarda ara" />
      </label>

      <div className="conversation-list">
        {filtered.map((conversation) => (
          <button
            type="button"
            key={conversation.id}
            className={`conversation-item${selectedId === conversation.id ? ' selected' : ''}`}
            onClick={() => onSelect(conversation)}
          >
            <div className="avatar" style={{ backgroundColor: conversation.color }}>
              {conversation.avatarUrl
                ? <img src={conversation.avatarUrl} alt="" />
                : conversation.initials}
              {conversation.online && <span className="presence-dot" />}
            </div>
            <div className="conversation-copy">
              <div className="conversation-name-row">
                <strong>{conversation.name}</strong>
                <time>{formatConversationTime(conversation.time)}</time>
              </div>
              <div className="conversation-preview-row">
                <span>{conversation.preview}</span>
                {conversation.unread ? <b className="unread-badge">{conversation.unread}</b> : null}
              </div>
            </div>
          </button>
        ))}
        {filtered.length === 0 && (
          <p className="conversation-empty">
            {query ? 'Aramanla eşleşen bir sohbet bulunamadı.' : 'Henüz bir sohbetin yok. Arkadaşlarına mesaj gönderebilirsin.'}
          </p>
        )}
      </div>
    </aside>
  )
}
