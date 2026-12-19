import type { PresenceStatus } from '../presence/presenceStore'

function formatLastSeen(lastSeen: string | null) {
  if (!lastSeen) return 'Son görülme bilgisi yok'
  const date = new Date(lastSeen)
  const sameDay = date.toDateString() === new Date().toDateString()
  return `Son görülme ${sameDay ? 'bugün ' : ''}${date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`
}

export function PresenceLabel({ status, lastSeen }: { status: PresenceStatus; lastSeen: string | null }) {
  const label = status === 'ONLINE' ? 'Çevrimiçi' : status === 'IDLE' ? 'Boşta' : formatLastSeen(lastSeen)
  return (
    <span className={`presence-label ${status.toLowerCase()}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  )
}
