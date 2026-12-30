import { supabase } from '../../lib/supabase'

const RETURN_KEY = 'ayur-google-return'
export const GOOGLE_CALLBACK_PATH = '/auth/callback'

export function authDestination(value: unknown) {
  if (typeof value !== 'string' || /[\r\n\t]/.test(value) || !/^\/(?![/\\])/.test(value)) return '/'

  try {
    const url = new URL(value, window.location.origin)
    if (url.origin !== window.location.origin || /^\/(login|signup|auth|forgot-password|reset-password)(?:\/|$)/.test(url.pathname)) return '/'
    return url.pathname + url.search + url.hash
  } catch {
    return '/'
  }
}

export function getGoogleReturn() {
  const pending = new URLSearchParams(sessionStorage.getItem(RETURN_KEY) ?? '')
  return {
    from: authDestination(pending.get('from')),
    page: pending.get('page') === '/signup' ? '/signup' : '/login',
  }
}

export function clearGoogleReturn() {
  sessionStorage.removeItem(RETURN_KEY)
}

export async function signInWithGoogle(from: string, page: '/login' | '/signup') {
  const settings = await fetch(new URL('/auth/v1/settings', import.meta.env.VITE_SUPABASE_URL), {
    headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!settings.ok) throw new Error('AYUR couldn’t check Google sign-in availability. Try again.')
  const body: unknown = await settings.json()
  const external = typeof body === 'object' && body !== null && 'external' in body
    ? (body as { external?: unknown }).external
    : undefined
  const googleEnabled = typeof external === 'object' && external !== null && (external as { google?: unknown }).google === true
  if (!googleEnabled) throw new Error('Google sign-in is not enabled for this AYUR project yet. You can continue with email.')

  sessionStorage.setItem(RETURN_KEY, new URLSearchParams({ from, page }).toString())
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: new URL(GOOGLE_CALLBACK_PATH, window.location.origin).href },
  })
  if (error) throw error
}
