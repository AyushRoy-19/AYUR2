import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import AuthSectionOne from '../../components/ui/auth-section-1'
import { supabase } from '../../lib/supabase'
import { useSession } from './session'

const MIN_PASSWORD_LENGTH = 12
const MAX_PASSWORD_LENGTH = 72
const NEUTRAL_RESET_MESSAGE = 'If an account exists for that email, we’ve sent a password reset link.'

export function ForgotPassword() {
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim()
    setBusy(true)
    setFeedback(undefined)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: new URL('/reset-password', window.location.origin).href,
      })
      if (error && (error.status === 429 || error.message.toLowerCase().includes('rate limit'))) {
        setFeedback({ message: 'Too many requests. Please wait a moment and try again.', error: true })
      } else {
        // Always show a neutral confirmation message to prevent email enumeration.
        setFeedback({ message: NEUTRAL_RESET_MESSAGE, error: false })
      }
    } catch {
      setFeedback({ message: NEUTRAL_RESET_MESSAGE, error: false })
    } finally {
      setBusy(false)
    }
  }

  return <AuthSectionOne title="Reset your password" description="Enter your account email and we’ll send a reset link if it’s registered.">
    <form className="auth-form" onSubmit={submit} aria-busy={busy}>
      <label className="field">Email<input className="input" name="email" type="email" autoComplete="email" required /></label>
      <ArrowFillButton className="w-full" type="submit" disabled={busy}>
        {busy ? 'Sending link…' : 'Send reset link'}
      </ArrowFillButton>
      {feedback && <p className={feedback.error ? 'auth-feedback auth-error' : 'auth-feedback'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    </form>
    <p className="auth-switch">Remembered it? <Link to="/login">Sign in</Link></p>
  </AuthSectionOne>
}

function hasRecoveryParam() {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return search.has('code') || hash.has('access_token')
}

export function ResetPassword({ onComplete }: { onComplete?: () => void }) {
  const session = useSession()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [waiting, setWaiting] = useState(() => !session && hasRecoveryParam())
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>()

  useEffect(() => {
    if (session) {
      setWaiting(false)
      if (window.location.search || window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname)
      }
      return
    }
    if (!waiting) return
    const timer = window.setTimeout(() => setWaiting(false), 6000)
    return () => window.clearTimeout(timer)
  }, [session, waiting])

  if (!session) {
    if (waiting) {
      return <AuthSectionOne title="Set a new password" description="Verifying your reset link…">
        <p className="auth-feedback" role="status">Please wait…</p>
      </AuthSectionOne>
    }
    return <AuthSectionOne title="Set a new password" description="Open the password reset link from your email to continue.">
      <p className="auth-feedback auth-error" role="alert">Your reset link is missing or has expired.</p>
      <p className="auth-switch"><Link to="/forgot-password">Request a new reset link</Link></p>
    </AuthSectionOne>
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') ?? '')
    const confirmPassword = String(form.get('confirmPassword') ?? '')
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      setFeedback({ message: `Use between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`, error: true })
      return
    }
    if (password !== confirmPassword) {
      setFeedback({ message: 'Passwords do not match.', error: true })
      return
    }
    setBusy(true)
    setFeedback(undefined)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        setFeedback({
          message: error.message.toLowerCase().includes('password')
            ? `Choose a stronger password between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`
            : 'AYUR couldn’t update your password. Request a new reset link and try again.',
          error: true,
        })
        return
      }
      try {
        await supabase.auth.signOut({ scope: 'others' })
      } catch {
        // Password is already updated; ignore transient revocation error so user isn't misled.
      }
      if (window.location.search || window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname)
      }
      onComplete?.()
      navigate('/', { replace: true })
    } catch {
      setFeedback({ message: 'AYUR couldn’t update your password. Try again.', error: true })
    } finally {
      setBusy(false)
    }
  }

  return <AuthSectionOne title="Set a new password" description="Choose a strong new password for your AYUR account.">
    <form className="auth-form" onSubmit={submit} aria-busy={busy}>
      <div className="field">
        <label htmlFor="ayur-reset-password">New password</label>
        <div className="auth-password">
          <input
            id="ayur-reset-password" className="input" name="password"
            type={showPassword ? 'text' : 'password'} required
            minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH}
            autoComplete="new-password" aria-describedby="ayur-reset-hint"
          />
          <button type="button" className="auth-password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>
            {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </button>
        </div>
        <p id="ayur-reset-hint" className="auth-hint">Use 12 to 72 characters. A mix of words, numbers, or symbols works best.</p>
      </div>
      <label className="field">
        Confirm new password
        <input className="input" name="confirmPassword" type={showPassword ? 'text' : 'password'} required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_LENGTH} autoComplete="new-password" />
      </label>
      <ArrowFillButton className="w-full" type="submit" disabled={busy}>
        {busy ? 'Updating password…' : 'Update password'}
      </ArrowFillButton>
      {feedback && <p className={feedback.error ? 'auth-feedback auth-error' : 'auth-feedback'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    </form>
  </AuthSectionOne>
}
