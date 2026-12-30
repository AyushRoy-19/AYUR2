import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Link, Navigate, NavLink, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Admin from './features/admin/Admin'
import Search from './features/search/Search'
import Auth from './features/auth/Auth'
import Reservations from './features/reservations/Reservations'
import Dashboard from './features/pharmacy/Dashboard'
import { SessionContext, useSession } from './features/auth/session'
import { ArrowFillButton, ArrowFillLink } from './components/ui/arrow-fill-button'

function Private({ children }: { children: JSX.Element }) {
  const s = useSession(), { pathname } = useLocation()
  return s ? children : <Navigate to="/login" state={{ from: pathname }} replace />
}
export default function App() {
  const [s, set] = useState<Session | null>()
  useEffect(() => {
    supabase.auth.getSession().then(r => set(r.data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, x) => set(x))
    return () => data.subscription.unsubscribe()
  }, [])
  if (s === undefined) return <p className="p-6">Loading…</p>
  const out = async () => { sessionStorage.clear(); await supabase.auth.signOut() }
  return <SessionContext.Provider value={s}><BrowserRouter>
    <header className="site-header">
      <nav className="site-width site-nav" aria-label="Main navigation">
        <Link to="/" className="brand" aria-label="Ayur home">
          <img src="/ayur-logo.webp" alt="" width={385} height={124} />
        </Link>
        <div className="site-nav-links">
          <NavLink to="/" end>Find medicine</NavLink>
          <NavLink to="/reservations">My reservations</NavLink>
          <NavLink to="/pharmacist">For pharmacies</NavLink>
        </div>
        {s
          ? <ArrowFillButton variant="outline" size="compact" className="nav-action" onClick={out}>Sign out</ArrowFillButton>
          : <ArrowFillLink size="compact" className="nav-action" to="/login">Sign in</ArrowFillLink>}
      </nav>
    </header>
    <main className="site-width site-main"><Routes>
      <Route path="/" element={<Search />} />
      <Route path="/login" element={<Auth />} />
      <Route path="/reservations" element={<Private><Reservations /></Private>} />
      <Route path="/pharmacist" element={<Private><Dashboard /></Private>} />
      <Route path="/admin" element={<Private><Admin /></Private>} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes></main>
  </BrowserRouter></SessionContext.Provider>
}
