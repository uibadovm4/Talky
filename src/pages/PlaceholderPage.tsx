import { Phone, UserRoundSearch } from 'lucide-react'
import type { ReactNode } from 'react'

interface PlaceholderPageProps {
  title: string
  description: string
  type: 'friends' | 'calls'
}

export function PlaceholderPage({ title, description, type }: PlaceholderPageProps) {
  const icon: ReactNode = type === 'friends' ? <UserRoundSearch size={44} /> : <Phone size={44} />

  return (
    <main className="secondary-page">
      <section className="secondary-empty-card">
        <div className="secondary-empty-icon">{icon}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </section>
    </main>
  )
}
