import { ChevronRight, Info, LogOut, MonitorCog, Moon, Palette, Sun, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useTheme } from '../theme/useTheme'
import { useAuth } from '../auth/useAuth'
import { useToast } from '../components/useToast'

export function SettingsPage() {
  const { theme, setTheme } = useTheme()
  const { logout } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()

  const signOut = async () => {
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Çıkış yapılamadı.', 'error')
    }
  }

  return (
    <main className="settings-page">
      <div className="settings-container">
        <header className="settings-header">
          <p className="eyebrow">Talky</p>
          <h1>Ayarlar</h1>
        </header>

        <section className="settings-section">
          <h2><Palette size={20} /> Tema</h2>
          <div className="theme-options" role="radiogroup" aria-label="Tema">
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              className={`theme-option${theme === 'light' ? ' selected' : ''}`}
              onClick={() => setTheme('light')}
            >
              <span className="theme-preview light-preview"><Sun size={18} /></span>
              <span>Açık</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              className={`theme-option${theme === 'dark' ? ' selected' : ''}`}
              onClick={() => setTheme('dark')}
            >
              <span className="theme-preview dark-preview"><Moon size={18} /></span>
              <span>Koyu</span>
            </button>
          </div>
        </section>

        <section className="settings-section">
          <h2><MonitorCog size={20} /> Görünüm</h2>
          <button type="button" className="settings-row">
            <div>
              <strong>Bildirimler</strong>
              <span>Mesaj bildirimlerini yönet</span>
            </div>
            <ChevronRight size={20} />
          </button>
          <button type="button" className="settings-row">
            <div>
              <strong>Mesaj görünümü</strong>
              <span>Konuşma ve yazı tercihleri</span>
            </div>
            <ChevronRight size={20} />
          </button>
        </section>

        <section className="settings-section">
          <h2><UserRound size={20} /> Hesap</h2>
          <Link to="/profile" className="settings-row settings-link">
            <div>
              <strong>Profil ve güvenlik</strong>
              <span>Profil bilgilerini, e-postanı ve şifreni düzenle</span>
            </div>
            <ChevronRight size={20} />
          </Link>
          <button type="button" className="settings-row danger-row" onClick={() => void signOut()}>
            <div>
              <strong>Çıkış yap</strong>
              <span>Talky hesabından güvenli şekilde çık</span>
            </div>
            <LogOut size={20} />
          </button>
        </section>

        <section className="settings-section">
          <h2><Info size={20} /> Uygulama hakkında</h2>
          <div className="settings-row static-row">
            <div>
              <strong>Talky</strong>
              <span>Ibadovs</span>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
