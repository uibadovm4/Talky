import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'

export function ProtectedRoute() {
  const { user, loading, error, refreshUser } = useAuth()
  const location = useLocation()

  if (loading) return <div className="full-page-state"><span className="spinner" /> Talky yükleniyor...</div>
  if (error) {
    return (
      <div className="full-page-state">
        <h1>Talky sunucusuna ulaşılamıyor</h1>
        <p>{error}</p>
        <button type="button" className="primary-button" onClick={() => void refreshUser().catch(() => undefined)}>Yeniden dene</button>
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />
  return <Outlet />
}

export function GuestRoute() {
  const { user, loading, error } = useAuth()
  if (loading) return <div className="full-page-state"><span className="spinner" /> Talky yükleniyor...</div>
  if (error) {
    return <div className="full-page-state"><h1>Talky sunucusuna ulaşılamıyor</h1><p>{error}</p></div>
  }
  if (user) return <Navigate to="/" replace />
  return <Outlet />
}
