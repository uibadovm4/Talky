import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { PasswordField } from '../components/PasswordField'
import { useAuth } from '../auth/useAuth'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const destination = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/'
  const notice = (location.state as { notice?: string } | null)?.notice

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(email, password, remember)
      navigate(destination, { replace: true })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Giriş yapılamadı.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell heading="Tekrar merhaba" subtitle="Sohbetlerine devam etmek için giriş yap.">
      <form className="auth-form" onSubmit={submit}>
        {notice && <div className="form-success" role="status">{notice}</div>}
        {error && <div className="form-alert" role="alert">{error}</div>}
        <div className="form-field">
          <label htmlFor="login-email">E-posta</label>
          <input id="login-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <PasswordField label="Şifre" id="login-password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        <div className="auth-options">
          <label className="checkbox-field">
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            <span>Beni hatırla</span>
          </label>
          <Link to="/forgot-password">Şifremi unuttum</Link>
        </div>
        <button type="submit" className="primary-button auth-submit" disabled={loading}>
          {loading && <span className="spinner" aria-hidden="true" />}
          {loading ? 'Giriş yapılıyor...' : 'Giriş yap'}
        </button>
      </form>
      <p className="auth-switch">Talky’de yeni misin? <Link to="/register">Hesap oluştur</Link></p>
    </AuthShell>
  )
}
