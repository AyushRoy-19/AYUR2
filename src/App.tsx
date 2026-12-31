
import { lazy, Suspense, useEffect, useState } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  Navigate,
  useLocation,
} from 'react-router-dom'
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

const GoogleAuthCallback = lazy(() =>
  import('./features/auth/Auth').then((module) => ({
    default: module.GoogleAuthCallback,
  }))
)

function Private({ children }: { children: JSX.Element }) {
  const session = useSession()
  const { pathname } = useLocation()

  return session ? (
    children
  ) : (
    <Navigate to="/login" state={{ from: pathname }} replace />
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>()

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, updatedSession) => {
      setSession(updatedSession)
    })

    return () => subscription.unsubscribe()
  }, [])

  if (session === undefined) {
    return (
      <p className="p-6" role="status">
        Loading application...
      </p>
    )
  }

  const handleSignOut = async () => {
    sessionStorage.clear()
    await supabase.auth.signOut()
  }

  return (
    <SessionContext.Provider value={session}>
      <BrowserRouter>
        <header className="site-header">
          <nav
            className="site-width site-nav"
            aria-label="Main navigation"
          >
            <Link to="/" className="brand" aria-label="Ayur home">
              <img
                src="/ayur-logo.webp"
                alt=""
                width={385}
                height={124}
              />
            </Link>

            <DoomDock
              signedIn={Boolean(session)}
              onSignOut={handleSignOut}
            />
          </nav>
        </header>

        <main className="site-width site-main" aria-label="Main content">
          <Suspense
            fallback={
              <p role="status" className="p-6">
                Loading page...
              </p>
            }
          >
            <Routes>
              <Route path="/" element={<Search />} />
              <Route
                path="/login"
                element={<Auth key="sign-in" mode="sign-in" />}
              />
              <Route
                path="/signup"
                element={<Auth key="sign-up" mode="sign-up" />}
              />
              <Route
                path={GOOGLE_CALLBACK_PATH}
                element={<GoogleAuthCallback />}
              />
              <Route
                path="/reservations"
                element={
                  <Private>
                    <Reservations />
                  </Private>
                }
              />
              <Route
                path="/pharmacist"
                element={
                  <Private>
                    <Dashboard />
                  </Private>
                }
              />
              <Route
                path="/admin"
                element={
                  <Private>
                    <Admin />
                  </Private>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
      </BrowserRouter>
    </SessionContext.Provider>
  )
}
