import type { CSSProperties } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ClipboardList, Cross, LogIn, LogOut, Search } from 'lucide-react'

// The supplied Floating Liquid Dock adapted to AYUR's routes.
const destinations = [
  { to: '/', label: 'Find medicine', icon: Search },
  { to: '/reservations', label: 'My reservations', icon: ClipboardList },
  { to: '/pharmacist', label: 'For pharmacies', icon: Cross },
  { to: '/login', label: 'Sign in', icon: LogIn },
]

export default function DoomDock({ signedIn, onSignOut }: { signedIn: boolean; onSignOut: () => void }) {
  const location = useLocation()
  const links = signedIn ? destinations.slice(0, -1) : destinations
  const active = links.findIndex(({ to }) => location.pathname === to)
  return <div className="dock-wrap">
    <div className="liquid-dock" style={{ '--active-slot': active } as CSSProperties}>
      {active >= 0 && <span className="dock-active-well" aria-hidden="true" />}
      {links.map(({ to, label, icon: Icon }) => <NavLink key={to} className="dock-item" to={to} end>
        <Icon size={19} strokeWidth={1.9} aria-hidden />
        <span>{label}</span>
      </NavLink>)}
      {signedIn && <button type="button" className="dock-item" onClick={onSignOut}>
        <LogOut size={19} strokeWidth={1.9} aria-hidden />
        <span>Sign out</span>
      </button>}
    </div>
  </div>
}
