import { FormEvent, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useSession } from '../hooks/session'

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
  return <form onSubmit={submit} className="card mx-auto mt-6 max-w-md space-y-4 !p-8">
    <h1 className="text-2xl font-bold">{isNew ? 'Create account' : 'Sign in'}</h1>
    {isNew && <label className="field">Name<input name="name" required className="input" /></label>}
    <label className="field">Email<input name="email" type="email" required className="input" /></label>
    <label className="field">Password<input name="password" type="password" minLength={8} required className="input" /></label>
    <button className="btn w-full">{isNew ? 'Create account' : 'Sign in'}</button>
    <p role="status">{msg}</p>
    <button type="button" className="btn-ghost w-full" onClick={() => setNew(!isNew)}>{isNew ? 'I have an account' : 'Create an account'}</button>
  </form>
}
