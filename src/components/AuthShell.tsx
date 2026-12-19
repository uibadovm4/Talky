import { Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { BrandLogo } from './BrandLogo'
import { useTheme } from '../theme/useTheme'

export function AuthShell({ children, heading, subtitle }: { children: ReactNode; heading: string; subtitle: string }) {
  const { theme, toggleTheme } = useTheme()
  return (
    <main className="auth-page">
      <button
        type="button"
        className="icon-button auth-theme-toggle"
        aria-label={theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'}
        onClick={toggleTheme}
      >
        {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
      </button>
      <section className="auth-card">
        <div className="auth-brand"><BrandLogo /></div>
        <header className="auth-heading">
          <h1>{heading}</h1>
          <p>{subtitle}</p>
        </header>
        {children}
      </section>
      <p className="auth-footer">Talky · Güvenli ve samimi iletişim</p>
    </main>
  )
}
