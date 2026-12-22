import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Public values (safe in the browser). Set them in web/.env.local:
//   VITE_SUPABASE_URL=https://<project>.supabase.co
//   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... (or the legacy anon key)
// Without them the app falls back to the mock sign-in (admin/admin) for offline UI work.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null

/** Turns Supabase Auth errors into plain sentences for the forms. */
export function authMessage(error: { message?: string; code?: string; status?: number } | null | undefined): string {
  if (!error) return ''
  const code = error.code ?? ''
  const msg = error.message ?? ''
  if (code === 'invalid_credentials') return 'Incorrect email or password.'
  if (code === 'otp_expired' || /expired|invalid/i.test(msg) && /otp|token/i.test(msg)) return 'That code is wrong or has expired. Check the latest email, or send a new code.'
  if (code === 'over_email_send_rate_limit' || error.status === 429) return 'Too many emails sent. Wait a minute and try again.'
  if (code === 'weak_password') return 'That password is too weak. Use the suggestion or add more characters.'
  if (code === 'same_password') return 'The new password must be different from the current one.'
  if (code === 'email_address_invalid') return 'Enter a valid email address.'
  if (code === 'user_not_found') return 'No account uses that email.'
  return msg || 'Something went wrong. Try again.'
}
