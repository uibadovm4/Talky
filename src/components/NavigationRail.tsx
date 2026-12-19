import { MessageCircle, Users, Phone, Settings, Moon, Sun } from 'lucide-react'
import { NavLink, Link } from 'react-router-dom'
import { BrandLogo } from './BrandLogo'
import { useTheme } from '../theme/useTheme'
import { useAuth } from '../auth/useAuth'

const navigationItems = [
  { to: '/', key: 'messages', label: 'Mesajlar', icon: MessageCircle },
  { to: '/friends', key: 'friends', label: 'Arkadaşlar', icon: Users },
  { to: '/calls', key: 'calls', label: 'Aramalar', icon: Phone },
  { to: '/settings', key: 'settings', label: 'Ayarlar', icon: Settings },
] as const

export function NavigationRail() {
  const { theme, toggleTheme } = useTheme()
  const { user } = useAuth()

  return (
    <aside className="navigation-rail" aria-label="Ana navigasyon">
      <BrandLogo compact />

      <nav className="navigation-list">
        {navigationItems.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.key}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
              aria-label={item.label}
            >
              <span className="nav-icon">
                <Icon size={21} strokeWidth={2} />
              </span>
              <span className="nav-label">{item.label}</span>
            </NavLink>
          )
        })}
      </nav>

      <div className="rail-footer">
        <button
          type="button"
          className="icon-button rail-theme-button"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? 'Koyu temaya geç' : 'Açık temaya geç'}
        >
          {theme === 'light' ? <Moon size={21} /> : <Sun size={21} />}
        </button>
        <Link to="/profile" className="profile-avatar" aria-label="Profilin">
          {user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user?.username.slice(0, 2).toUpperCase()}
        </Link>
      </div>
    </aside>
  )
}
