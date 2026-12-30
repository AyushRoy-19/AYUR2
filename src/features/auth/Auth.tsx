import { FormEvent, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { ArrowFillButton } from '../../components/ui/arrow-fill-button'
import { supabase } from '../../lib/supabase'
import { useSession } from './session'

export default function Auth() {
  const session = useSession(), from = useLocation().state?.from ?? '/'
  const [isNew, setNew] = useState(false), [msg, setMsg] = useState('')
  if (session) return <Navigate to={from} replace />
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    const creds = { email: f.email, password: f.password }
    const { data, error } = isNew
      ? await supabase.auth.signUp({ ...creds, options: { data: { full_name: f.name }, emailRedirectTo: location.origin } })
      : await supabase.auth.signInWithPassword(creds)
    setMsg(error?.message ?? (data.session ? '' : 'Check your email to confirm your account.'))
  }
  return <section className="card auth-panel">
    <div className="auth-art" aria-hidden />
    <form onSubmit={submit} className="auth-form space-y-4">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal hover:underline"><ArrowLeft size={16} aria-hidden /> Find medicine</Link>
      <h1 className="text-3xl font-extrabold">{isNew ? 'Create account' : 'Sign in'}</h1>
      {isNew && <label className="field">Name<input name="name" autoComplete="name" required className="input" /></label>}
      <label className="field">Email<input name="email" type="email" autoComplete="email" required className="input" /></label>
      <label className="field">Password<input name="password" type="password" autoComplete={isNew ? 'new-password' : 'current-password'} minLength={8} required className="input" /></label>
      <ArrowFillButton className="w-full" type="submit">{isNew ? 'Create account' : 'Sign in'}</ArrowFillButton>
      <p role="status" className={msg ? 'text-sm' : 'sr-only'}>{msg}</p>
      <ArrowFillButton variant="outline" className="w-full" onClick={() => setNew(!isNew)}>{isNew ? 'I have an account' : 'Create an account'}</ArrowFillButton>
    </form>
  </section>
}
