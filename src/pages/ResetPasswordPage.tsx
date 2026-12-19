import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { PasswordField } from '../components/PasswordField'
import { apiRequest, jsonBody } from '../services/api'

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (password !== confirmation) {
      setError('Şifreler eşleşmiyor.')
      return
    }
    setLoading(true)
    try {
      await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: jsonBody({ token, password }),
      })
      navigate('/login', { replace: true, state: { notice: 'Şifren yenilendi. Yeni şifrenle giriş yapabilirsin.' } })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Şifre yenilenemedi.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell heading="Yeni şifre belirle" subtitle="Hesabın için yeni ve güvenli bir şifre oluştur.">
      {!token ? (
        <div className="form-alert" role="alert">Sıfırlama bağlantısı eksik. <Link to="/forgot-password">Yeni bağlantı iste</Link>.</div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          {error && <div className="form-alert" role="alert">{error}</div>}
          <PasswordField label="Yeni şifre" id="reset-password" autoComplete="new-password" required minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} />
          <PasswordField label="Yeni şifre tekrarı" id="reset-confirmation" autoComplete="new-password" required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          <p className="password-hint">En az 10 karakter; küçük harf, büyük harf ve rakam içermeli.</p>
          <button type="submit" className="primary-button auth-submit" disabled={loading}>
            {loading && <span className="spinner" aria-hidden="true" />}
            {loading ? 'Kaydediliyor...' : 'Şifremi güncelle'}
          </button>
        </form>
      )}
    </AuthShell>
  )
}
