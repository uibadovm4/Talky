import { MessageCircleMore } from 'lucide-react'

export function EmptyChat() {
  return (
    <section className="empty-chat" aria-label="Sohbet seçilmedi">
      <div className="empty-illustration">
        <div className="empty-orbit orbit-one" />
        <div className="empty-orbit orbit-two" />
        <div className="empty-logo">
          <MessageCircleMore size={54} strokeWidth={1.7} />
        </div>
      </div>
      <h2>Hoş geldin</h2>
      <p>Devam etmek için bir konuşma seç veya yeni bir sohbet başlat.</p>
    </section>
  )
}
