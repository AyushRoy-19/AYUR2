import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import Admin from './features/admin/Admin'
import Search from './features/search/Search'
import Reservations from './features/reservations/Reservations'
import Dashboard from './features/pharmacy/Dashboard'
import { SessionContext, useSession } from './features/auth/session'
import { GOOGLE_CALLBACK_PATH } from './features/auth/googleOAuth'
import DoomDock from './components/ui/doom-dock'

const Auth = lazy(() => import('./features/auth/Auth'))
const GoogleAuthCallback = lazy(() => import('./features/auth/Auth').then(module => ({ default: module.GoogleAuthCallback })))
const ForgotPassword = lazy(() => import('./features/auth/PasswordReset').then(module => ({ default: module.ForgotPassword })))
const ResetPassword = lazy(() => import('./features/auth/PasswordReset').then(module => ({ default: module.ResetPassword })))
const Privacy = lazy(() => import('./features/legal/Privacy'))

function Private({ children }: { children: JSX.Element }) {
  const s = useSession(), { pathname } = useLocation()
  return s ? children : <Navigate to="/login" state={{ from: pathname }} replace />
}

function AdminRoute() {
  const s = useSession()
  const uid = s?.user.id
  const [allowed, setAllowed] = useState<boolean>()
  useEffect(() => {
    setAllowed(undefined)
    if (!uid) return
    let active = true
    supabase.rpc('is_admin').then(({ data, error }) => {
      if (active) setAllowed(!error && data === true)
    })
    return () => { active = false }
  }, [uid])
  if (!uid) return <Navigate to="/login" state={{ from: '/admin' }} replace />
  if (allowed === undefined) return <p role="status">Loading…</p>
  if (!allowed) return <p className="card" role="alert">You don’t have access to this page.</p>
  return <Admin />
}

export default function App() {
  const [s, set] = useState<Session | null>()
  const [recovery, setRecovery] = useState(false)

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(async r => {
      if (!active) return
      if (!r.data.session) {
        set(null)
        return
      }
      const { error } = await supabase.auth.getUser()
      if (!active) return
      if (error && (error.status === 401 || error.status === 403)) {
        await supabase.auth.signOut({ scope: 'local' })
        set(null)
        return
      }
      set(r.data.session)
    })
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      else if (event === 'SIGNED_OUT') setRecovery(false)
      set(nextSession)
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  if (s === undefined) return <p className="p-6">Loading…</p>

  const out = async () => {
    sessionStorage.clear()
    try {
      const { error } = await supabase.auth.signOut({ scope: 'global' })
      if (error) await supabase.auth.signOut({ scope: 'local' })
    } catch {
      await supabase.auth.signOut({ scope: 'local' })
    } finally {
      setRecovery(false)
      set(null)
    }
  }

  return <SessionContext.Provider value={s}><BrowserRouter>
    <header className="site-header">
      <nav className="site-width site-nav" aria-label="Main navigation">
        <Link to="/" className="brand" aria-label="Ayur home">
          <img src="/ayur-logo.webp" alt="" width={385} height={124} />
        </Link>
        <DoomDock signedIn={Boolean(s)} onSignOut={out} />
      </nav>
    </header>
    <main className="site-width site-main">
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Routes>
          <Route path="/reset-password" element={<ResetPassword onComplete={() => setRecovery(false)} />} />
          {recovery && <Route path="*" element={<Navigate to="/reset-password" replace />} />}
          <Route path="/" element={<Search />} />
          <Route path="/login" element={<Auth key="sign-in" mode="sign-in" />} />
          <Route path="/signup" element={<Auth key="sign-up" mode="sign-up" />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path={GOOGLE_CALLBACK_PATH} element={<GoogleAuthCallback />} />
          <Route path="/reservations" element={<Private><Reservations /></Private>} />
          <Route path="/pharmacist" element={<Private><Dashboard /></Private>} />
          <Route path="/admin" element={<AdminRoute />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Suspense>
    </main>
  </BrowserRouter></SessionContext.Provider>
}
