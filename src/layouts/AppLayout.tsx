import { Outlet } from 'react-router-dom'
import { NavigationRail } from '../components/NavigationRail'
import { PresenceProvider } from '../presence/PresenceProvider'
import { CallProvider } from '../calls/CallProvider'

export function AppLayout() {
  return (
    <PresenceProvider>
      <CallProvider>
        <div className="app-shell">
          <NavigationRail />
          <Outlet />
        </div>
      </CallProvider>
    </PresenceProvider>
  )
}
