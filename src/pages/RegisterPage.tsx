import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { AuthShell } from '../components/AuthShell'
import { PasswordField } from '../components/PasswordField'

export function RegisterPage() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (password !== passwordConfirmation) {
      setError('Şifreler eşleşmiyor.')
      return
    }
    setLoading(true)
    try {
      await register(email, username, password, passwordConfirmation)
      navigate('/', { replace: true })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Hesap oluşturulamadı.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell heading="Talky’ye katıl" subtitle="Yeni hesabını oluştur, sohbete hemen başla.">
      <form className="auth-form" onSubmit={submit}>
        {error && <div className="form-alert" role="alert">{error}</div>}
        <div className="form-field">
          <label htmlFor="register-email">E-posta</label>
          <input id="register-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <div className="form-field">
          <label htmlFor="register-username">Kullanıcı adı</label>
          <input id="register-username" autoComplete="username" required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]+" value={username} onChange={(event) => setUsername(event.target.value)} />
          <span className="field-hint">3–24 karakter; harf, rakam ve alt çizgi.</span>
        </div>
        <PasswordField label="Şifre" id="register-password" autoComplete="new-password" required minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} />
        <PasswordField label="Şifre tekrarı" id="register-password-confirmation" autoComplete="new-password" required value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} />
        <p className="password-hint">En az 10 karakter; küçük harf, büyük harf ve rakam içermeli.</p>
        <button type="submit" className="primary-button auth-submit" disabled={loading}>
          {loading && <span className="spinner" aria-hidden="true" />}
          {loading ? 'Hesap oluşturuluyor...' : 'Hesap oluştur'}
        </button>
      </form>
      <p className="auth-switch">Zaten hesabın var mı? <Link to="/login">Giriş yap</Link></p>
    </AuthShell>
  )
}
