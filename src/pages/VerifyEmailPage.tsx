import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { apiRequest, jsonBody } from '../services/api'

export function VerifyEmailPage() {
  const [params] = useSearchParams()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const token = params.get('token')
  const startedToken = useRef<string | null>(null)

  useEffect(() => {
    if (!token || startedToken.current === token) {
      return
    }
    startedToken.current = token
    apiRequest<{ message: string }>('/profile/verify-email', {
      method: 'POST',
      body: jsonBody({ token }),
    }).then((result) => setMessage(result.message)).catch((requestError: unknown) => {
      setMessage('')
      setError(requestError instanceof Error ? requestError.message : 'E-posta doğrulanamadı.')
    })
  }, [token])

  return (
    <AuthShell heading="E-posta doğrulama" subtitle="Talky hesap güvenliğini korumaya yardımcı olur.">
      {!token && <div className="form-alert" role="alert">Doğrulama bağlantısı eksik.</div>}
      {token && !message && !error && <p className="loading-message"><span className="spinner" /> E-posta adresiniz doğrulanıyor...</p>}
      {message && <div className="form-success" role="status">{message}</div>}
      {error && <div className="form-alert" role="alert">{error}</div>}
      <p className="auth-switch"><Link to="/login">Giriş sayfasına dön</Link></p>
    </AuthShell>
  )
}
