import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Admin from './pages/Admin'
import Search from './pages/Search'
import Auth from './pages/Auth'
import Reservations from './pages/customer/Reservations'
import Dashboard from './pages/pharmacist/Dashboard'
import { SessionContext, useSession } from './hooks/session'
import './index.css'

function Private({ children }: { children: JSX.Element }) {
  const s = useSession(), { pathname } = useLocation()
  return s ? children : <Navigate to="/login" state={{ from: pathname }} replace />
}
function App() {
  const [s, set] = useState<Session | null>()
  useEffect(() => {
    supabase.auth.getSession().then(r => set(r.data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, x) => set(x))
    return () => data.subscription.unsubscribe()
  }, [])
  if (s === undefined) return <p className="p-6">Loading…</p>
  const out = async () => { sessionStorage.clear(); await supabase.auth.signOut() }
  return <SessionContext.Provider value={s}><BrowserRouter>
    <header className="sticky top-0 z-10 border-b border-navy/10 bg-white/90 backdrop-blur"><nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-sm font-medium">
      <Link to="/" className="mr-auto flex items-center gap-2 text-2xl font-extrabold text-teal"><span aria-hidden className="grid size-9 place-items-center rounded-xl bg-teal text-white">+</span>Ayur</Link>
      <Link to="/reservations">My reservations</Link><Link to="/pharmacist">For pharmacies</Link>
      {s ? <button className="btn-ghost" onClick={out}>Sign out</button> : <Link className="btn" to="/login">Sign in</Link>}
    </nav></header>
    <main className="mx-auto max-w-5xl px-4 py-8"><Routes>
      <Route path="/" element={<Search />} />
      <Route path="/login" element={<Auth />} />
      <Route path="/reservations" element={<Private><Reservations /></Private>} />
      <Route path="/pharmacist" element={<Private><Dashboard /></Private>} />
      <Route path="/admin" element={<Private><Admin /></Private>} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes></main>
  </BrowserRouter></SessionContext.Provider>
}
createRoot(document.getElementById('root')!).render(<App />)
