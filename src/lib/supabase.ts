import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    },
  },
)

const SAFE_MESSAGES = new Set([
  'Sign in first',
  'Choose 1 to 10 packs',
  'Listing not found',
  'This pharmacy is not accepting reservations',
  'You can hold up to 5 active reservations at a time',
  'Not enough stock',
  'Price changed. Search again to see the new price',
  'Invalid price',
  'You already have a registered pharmacy',
  'Application not found',
  'Not allowed',
  'This hold is no longer active',
  'Action not valid for this hold',
  'Could not generate a pickup code. Try again',
  'Sign in and accept the terms',
  'Invalid application payload',
  'Check the details and field lengths',
  'Check the details and licence expiry date',
  'Check the details, location, and licence expiry date',
  'Location must be in India',
  'Upload your licence',
  'Choose approve or reject',
  'Review note must be 500 characters or fewer',
  'Already reviewed',
  'Check phone and address length',
  'Provide both latitude and longitude',
  'Quantity must be between 0 and 100,000',
  'Price must be between 0 and 1,000,000',
  'AYUR couldn’t check Google sign-in availability. Try again.',
  'Google sign-in is not enabled for this AYUR project yet. You can continue with email.',
])

export function safeErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'object' && error !== null && 'message' in error && typeof (error as { message: unknown }).message === 'string'
      ? (error as { message: string }).message
      : ''
  return SAFE_MESSAGES.has(message) ? message : fallback
}

export async function runQuery<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as T
}
