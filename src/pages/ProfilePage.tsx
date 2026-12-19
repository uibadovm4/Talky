import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Camera, LogOut, Save, ShieldCheck, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useToast } from '../components/useToast'
import { PasswordField } from '../components/PasswordField'
import { apiRequest, jsonBody } from '../services/api'

export function ProfilePage() {
  const { user, refreshUser, logout } = useAuth()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [username, setUsername] = useState(user?.username ?? '')
  const [bio, setBio] = useState(user?.bio ?? '')
  const [email, setEmail] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [saving, setSaving] = useState(false)

  const submitProfile = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await apiRequest('/profile', { method: 'PATCH', body: jsonBody({ username, bio }) })
      await refreshUser()
      showToast('Profil bilgilerin güncellendi.')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Profil güncellenemedi.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const uploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const form = new FormData()
    form.append('avatar', file)
    setSaving(true)
    try {
      await apiRequest('/profile/avatar', { method: 'POST', body: form })
      await refreshUser()
      showToast('Profil fotoğrafın güncellendi.')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Profil fotoğrafı yüklenemedi.', 'error')
    } finally {
      setSaving(false)
      event.target.value = ''
    }
  }

  const submitEmail = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await apiRequest<{ message: string }>('/profile/email-change', {
        method: 'POST',
        body: jsonBody({ email, currentPassword: emailPassword }),
      })
      showToast(result.message)
      setEmail('')
      setEmailPassword('')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'E-posta değiştirme isteği gönderilemedi.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault()
    if (newPassword !== passwordConfirmation) {
      showToast('Yeni şifreler eşleşmiyor.', 'error')
      return
    }
    setSaving(true)
    try {
      const result = await apiRequest<{ message: string }>('/profile/password', {
        method: 'POST',
        body: jsonBody({ currentPassword, newPassword }),
      })
      showToast(result.message)
      setCurrentPassword('')
      setNewPassword('')
      setPasswordConfirmation('')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Şifre güncellenemedi.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const signOut = async () => {
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Çıkış yapılamadı.', 'error')
    }
  }

  return (
    <main className="settings-page profile-page">
      <div className="settings-container">
        <header className="settings-header">
          <p className="eyebrow">Hesap</p>
          <h1>Profilin</h1>
        </header>

        <section className="settings-section profile-summary">
          <div className="profile-picture">
            {user?.avatarUrl ? <img src={user.avatarUrl} alt={`${user.username} profil fotoğrafı`} /> : <UserRound size={32} />}
          </div>
          <div className="profile-summary-copy">
            <strong>@{user?.username}</strong>
            <span>{user?.email}</span>
            <span>Talky’ye katılma: {user?.createdAt ? new Date(user.createdAt).toLocaleDateString('tr-TR') : '—'}</span>
          </div>
          <label className="secondary-button avatar-upload-button">
            <Camera size={18} />
            Fotoğraf değiştir
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={uploadAvatar} disabled={saving} />
          </label>
        </section>

        <form className="settings-section profile-form" onSubmit={submitProfile}>
          <h2><UserRound size={20} /> Profil bilgileri</h2>
          <div className="form-field">
            <label htmlFor="profile-username">Kullanıcı adı</label>
            <input id="profile-username" value={username} required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]+" onChange={(event) => setUsername(event.target.value)} />
          </div>
          <div className="form-field">
            <label htmlFor="profile-bio">Hakkımda</label>
            <textarea id="profile-bio" value={bio} maxLength={500} rows={4} onChange={(event) => setBio(event.target.value)} />
            <span className="field-hint">{bio.length}/500 karakter</span>
          </div>
          <button type="submit" className="primary-button" disabled={saving}><Save size={18} /> Değişiklikleri kaydet</button>
        </form>

        <form className="settings-section profile-form" onSubmit={submitEmail}>
          <h2><ShieldCheck size={20} /> E-posta adresi</h2>
          <p className="section-description">Mevcut adresin: <strong>{user?.email}</strong>. Yeni adrese doğrulama bağlantısı gönderilir.</p>
          <div className="form-field">
            <label htmlFor="new-email">Yeni e-posta</label>
            <input id="new-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
          <PasswordField label="Mevcut şifre" id="email-current-password" autoComplete="current-password" required value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} />
          <button type="submit" className="outlined-button" disabled={saving}>Doğrulama bağlantısı gönder</button>
        </form>

        <form className="settings-section profile-form" onSubmit={submitPassword}>
          <h2><ShieldCheck size={20} /> Şifreyi değiştir</h2>
          <PasswordField label="Mevcut şifre" id="current-password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          <PasswordField label="Yeni şifre" id="new-password" autoComplete="new-password" required minLength={10} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          <PasswordField label="Yeni şifre tekrarı" id="password-confirmation" autoComplete="new-password" required value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} />
          <p className="password-hint">En az 10 karakter; küçük harf, büyük harf ve rakam içermeli.</p>
          <button type="submit" className="outlined-button" disabled={saving}>Şifremi güncelle</button>
        </form>

        <section className="settings-section profile-actions">
          <Link to="/settings" className="text-link">Ayarlar sayfasına dön</Link>
          <button type="button" className="danger-button" onClick={() => void signOut()}><LogOut size={18} /> Çıkış yap</button>
        </section>
      </div>
    </main>
  )
}
