import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { apiRequest, jsonBody } from '../services/api'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setMessage('')
    setError('')
    setLoading(true)
    try {
      const result = await apiRequest<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: jsonBody({ email }),
      })
      setMessage(result.message)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'İstek gönderilemedi.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell heading="Şifreni sıfırla" subtitle="E-posta adresini yaz; sana güvenli bir sıfırlama bağlantısı gönderelim.">
      <form className="auth-form" onSubmit={submit}>
        {message && <div className="form-success" role="status">{message}</div>}
        {error && <div className="form-alert" role="alert">{error}</div>}
        <div className="form-field">
          <label htmlFor="forgot-email">E-posta</label>
          <input id="forgot-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <button type="submit" className="primary-button auth-submit" disabled={loading}>
          {loading && <span className="spinner" aria-hidden="true" />}
          {loading ? 'Gönderiliyor...' : 'Sıfırlama bağlantısı gönder'}
        </button>
      </form>
      <p className="auth-switch"><Link to="/login">Giriş sayfasına dön</Link></p>
    </AuthShell>
  )
}
