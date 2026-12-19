import type { CSSProperties } from 'react'

interface MemberAvatarProps {
  username: string
  avatarUrl: string | null
  presence?: 'ONLINE' | 'IDLE' | 'OFFLINE'
  size?: 'regular' | 'large'
}

export function MemberAvatar({ username, avatarUrl, presence = 'OFFLINE', size = 'regular' }: MemberAvatarProps) {
  const initials = username.slice(0, 2).toUpperCase()
  return (
    <span
      className={`member-avatar ${size}${presence !== 'OFFLINE' ? ` ${presence.toLowerCase()}` : ''}`}
      style={{ '--avatar-hue': Array.from(username).reduce((sum, character) => sum + character.charCodeAt(0), 0) % 360 } as CSSProperties}
      aria-hidden="true"
    >
      {avatarUrl ? <img src={avatarUrl} alt="" /> : initials}
    </span>
  )
}
