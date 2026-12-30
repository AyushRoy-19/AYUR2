import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import AuthSectionOne from '../../components/ui/auth-section-1'
import { supabase } from '../../lib/supabase'
import { authDestination, clearGoogleReturn, getGoogleReturn, signInWithGoogle } from './googleOAuth'
import { useSession } from './session'

export function GoogleAuthCallback() {
  const session = useSession()
  const [{ from, page }] = useState(getGoogleReturn)
  useEffect(clearGoogleReturn, [])

  return session
    ? <Navigate to={from} replace />
    : <Navigate to={page} replace state={{ from, googleError: true }} />
}

export default function Auth({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const session = useSession()
  const routeState = useLocation().state
  const from = authDestination(routeState?.from)
  const isNew = mode === 'sign-up'
  const title = isNew ? 'Create your account' : 'Sign in to AYUR'
  const [busy, setBusy] = useState<'email' | 'google' | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | undefined>(() => routeState?.googleError
    ? { message: 'Google sign-in wasn’t completed. Try again or continue with email.', error: true }
    : undefined)

  if (session) return <Navigate to={from} replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email')).trim()
    const password = String(form.get('password'))
    const fullName = [form.get('firstName'), form.get('lastName')].map(name => String(name ?? '').trim()).filter(Boolean).join(' ')
    setFeedback(undefined)
    setBusy('email')
    try {
      const { data, error } = isNew
        ? await supabase.auth.signUp({
          email, password, options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
        })
        : await supabase.auth.signInWithPassword({ email, password })
      if (error) setFeedback({ message: error.message, error: true })
      else if (isNew && !data.session) setFeedback({ message: 'Check your email for a link to confirm your account.', error: false })
    } catch {
      setFeedback({ message: 'AYUR couldn’t complete your request. Try again.', error: true })
    } finally {
      setBusy(null)
    }
  }

  async function continueWithGoogle() {
    if (busy) return
    setFeedback(undefined)
    setBusy('google')
    try {
      await signInWithGoogle(from, isNew ? '/signup' : '/login')
    } catch (error) {
      clearGoogleReturn()
      setFeedback({ message: error instanceof Error ? error.message : 'AYUR couldn’t connect to Google. Try again.', error: true })
    } finally {
      setBusy(null)
    }
  }

  return <AuthSectionOne title={title} description={isNew
    ? 'Create an account to request holds and track your pickups.'
    : 'Sign in to manage your reservations and pickup codes.'}>
    <form className="auth-form" onSubmit={submit} aria-busy={Boolean(busy)}>
      {isNew && <div className="auth-name-fields">
        <label className="field">First name<input className="input" name="firstName" autoComplete="given-name" required pattern=".*\S.*" /></label>
        <label className="field">Last name<input className="input" name="lastName" autoComplete="family-name" /></label>
      </div>}
      <label className="field">Email<input className="input" name="email" type="email" autoComplete="email" required /></label>
      <div className="field">
        <label htmlFor="ayur-auth-password">Password</label>
        <div className="auth-password">
          <input
            id="ayur-auth-password" className="input" name="password"
            type={showPassword ? 'text' : 'password'} required minLength={isNew ? 8 : undefined}
            autoComplete={isNew ? 'new-password' : 'current-password'}
            aria-describedby={isNew ? 'ayur-password-hint' : undefined}
          />
          <button type="button" className="auth-password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>
            {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </button>
        </div>
        {isNew && <p id="ayur-password-hint" className="auth-hint">Use at least 8 characters.</p>}
      </div>
      <div className="auth-actions">
        <ArrowFillButton className="w-full" type="submit" disabled={Boolean(busy)}>
          {busy === 'email' ? (isNew ? 'Creating account…' : 'Signing in…') : (isNew ? 'Create account' : 'Sign in')}
        </ArrowFillButton>
        <button type="button" className="auth-google-button" disabled={Boolean(busy)} onClick={continueWithGoogle}>
          <img src="/google-g.png" width={18} height={18} alt="" />
          <span>{busy === 'google' ? 'Opening Google…' : 'Continue with Google'}</span>
        </button>
      </div>
      {feedback && <p className={feedback.error ? 'auth-feedback auth-error' : 'auth-feedback'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    </form>
    <p className="auth-switch">
      {isNew ? 'Already have an account?' : 'New to AYUR?'}{' '}
      <Link to={isNew ? '/login' : '/signup'} state={{ from }}>{isNew ? 'Sign in' : 'Create an account'}</Link>
    </p>
  </AuthSectionOne>
}
