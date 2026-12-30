import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import AuthSectionOne from '../../components/ui/auth-section-1'
import { safeErrorMessage, supabase } from '../../lib/supabase'
import { authDestination, clearGoogleReturn, getGoogleReturn, signInWithGoogle } from './googleOAuth'
import { useSession } from './session'

const MIN_PASSWORD_LENGTH = 12
const MAX_PASSWORD_LENGTH = 72

function hasOAuthError() {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return search.has('error') || search.has('error_description') || hash.has('error') || hash.has('error_description')
}

function hasOAuthCode() {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return search.has('code') || hash.has('access_token')
}

function authErrorMessage(error: { message: string; status?: number }, isNew: boolean): { message: string; error: boolean } {
  const text = error.message.toLowerCase()
  if (error.status === 429 || text.includes('rate limit') || text.includes('too many')) {
    return { message: 'Too many attempts. Please wait a moment and try again.', error: true }
  }
  if (isNew) {
    if (text.includes('already registered') || text.includes('already exists') || text.includes('user already')) {
      return { message: 'Check your email for a link to confirm your account.', error: false }
    }
    if (text.includes('password')) {
      return { message: `Choose a stronger password between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`, error: true }
    }
    return { message: 'AYUR couldn’t create your account right now. Check your details and try again.', error: true }
  }
  return { message: 'Email or password is incorrect.', error: true }
}

export function GoogleAuthCallback() {
  const session = useSession()
  const [{ from, page }] = useState(getGoogleReturn)
  const [failed, setFailed] = useState(hasOAuthError)

  useEffect(() => {
    if (session || failed) {
      clearGoogleReturn()
      return
    }
    const timeoutMs = hasOAuthCode() ? 8000 : 2500
    const timer = window.setTimeout(() => {
      clearGoogleReturn()
      setFailed(true)
    }, timeoutMs)
    return () => window.clearTimeout(timer)
  }, [session, failed])

  if (session) return <Navigate to={from} replace />
  if (failed) return <Navigate to={page} replace state={{ from, googleError: true }} />

  return <AuthSectionOne title="Completing sign-in" description="Please wait while AYUR verifies your Google session.">
    <p className="auth-feedback" role="status">Signing you in…</p>
  </AuthSectionOne>
}

export default function Auth({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const session = useSession()
  const routeState = useLocation().state
  const from = authDestination(routeState?.from)
  const isNew = mode === 'sign-up'
  const title = isNew ? 'Create your account' : 'Sign in to AYUR'
  const [busy, setBusy] = useState<'email' | 'google' | 'resend' | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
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
    if (isNew && (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH)) {
      setFeedback({ message: `Use between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters for your password.`, error: true })
      return
    }
    setFeedback(undefined)
    setPendingEmail(null)
    setBusy('email')
    try {
      const { data, error } = isNew
        ? await supabase.auth.signUp({
          email, password, options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
        })
        : await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        const result = authErrorMessage(error, isNew)
        setFeedback(result)
        if (isNew && !result.error) setPendingEmail(email)
      } else if (isNew && !data.session) {
        setPendingEmail(email)
        setFeedback({ message: 'Check your email for a link to confirm your account.', error: false })
      }
    } catch {
      setFeedback({ message: 'AYUR couldn’t complete your request. Try again.', error: true })
    } finally {
      setBusy(null)
    }
  }

  async function resendConfirmation() {
    if (!pendingEmail || busy) return
    setBusy('resend')
    try {
      await supabase.auth.resend({
        type: 'signup',
        email: pendingEmail,
        options: { emailRedirectTo: window.location.origin },
      })
      setFeedback({ message: 'If an unconfirmed account exists for that email, a new link has been sent.', error: false })
    } catch {
      setFeedback({ message: 'AYUR couldn’t resend the confirmation email right now. Try again shortly.', error: true })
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
      setFeedback({ message: safeErrorMessage(error, 'AYUR couldn’t connect to Google. Try again.'), error: true })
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
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="ayur-auth-password">Password</label>
          {!isNew && <Link className="text-xs font-semibold text-teal underline underline-offset-3" to="/forgot-password">Forgot password?</Link>}
        </div>
        <div className="auth-password">
          <input
            id="ayur-auth-password" className="input" name="password"
            type={showPassword ? 'text' : 'password'} required
            minLength={isNew ? MIN_PASSWORD_LENGTH : undefined}
            maxLength={isNew ? MAX_PASSWORD_LENGTH : undefined}
            autoComplete={isNew ? 'new-password' : 'current-password'}
            aria-describedby={isNew ? 'ayur-password-hint' : undefined}
          />
          <button type="button" className="auth-password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>
            {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </button>
        </div>
        {isNew && <p id="ayur-password-hint" className="auth-hint">Use 12 to 72 characters. A mix of words, numbers, or symbols works best.</p>}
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
      {isNew && pendingEmail && <button type="button" className="justify-self-start text-sm font-semibold text-teal underline underline-offset-3" disabled={Boolean(busy)} onClick={resendConfirmation}>
        {busy === 'resend' ? 'Sending…' : 'Resend confirmation email'}
      </button>}
    </form>
    <p className="auth-switch">
      {isNew ? 'Already have an account?' : 'New to AYUR?'}{' '}
      <Link to={isNew ? '/login' : '/signup'} state={{ from }}>{isNew ? 'Sign in' : 'Create an account'}</Link>
      {' · '}
      <Link to="/privacy">Privacy notice</Link>
    </p>
  </AuthSectionOne>
}
