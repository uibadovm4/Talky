import { MessageCircleMore } from 'lucide-react'

interface BrandLogoProps {
  compact?: boolean
}

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <div className="brand" aria-label="Talky">
      <div className="brand-mark">
        <MessageCircleMore size={25} strokeWidth={2.2} aria-hidden="true" />
      </div>
      {!compact && <span className="brand-name">Talky</span>}
    </div>
  )
}
