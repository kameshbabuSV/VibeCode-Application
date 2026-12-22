import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Public values (safe in the browser). Set them in web/.env.local:
//   VITE_SUPABASE_URL=https://<project>.supabase.co
//   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... (or the legacy anon key)
// Without them the app falls back to the mock sign-in (admin/admin) for offline UI work.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null

/** Shown when an email/password pair doesn't match. Deliberately the same whether the email has no
 *  account or the password is wrong, so the sign-in form can't be used to find out who uses KleanAspect. */
export const WRONG_SIGN_IN = 'Email or password is incorrect.'

/** Turns Supabase Auth errors into plain sentences for the forms. */
export function authMessage(error: { message?: string; code?: string; status?: number; name?: string } | null | undefined): string {
  if (!error) return ''
  const code = error.code ?? ''
  const msg = error.message ?? ''
  // No answer from Supabase at all: offline, or the request was blocked. (supabase-js also uses
  // AuthRetryableFetchError for 5xx answers, so only a missing status means "no connection".)
  if (!error.status && (error.name === 'AuthRetryableFetchError' || /failed to fetch|network ?error|load failed/i.test(msg)))
    return "Can't reach KleanAspect. Check your internet connection and try again."
  // The email provider refused or failed (SMTP settings, provider outage, daily limit).
  if (/error sending .*email|sending .*email failed|smtp/i.test(msg))
    return "We couldn't send the email just now. Try again in a few minutes. If it keeps happening, contact support."
  if (code === 'invalid_credentials') return WRONG_SIGN_IN
  if (code === 'email_not_confirmed') return 'This email was never confirmed. Choose "Create an account" with it to get a new code.'
  if (code === 'user_banned') return 'This account is blocked. Contact support if you think this is a mistake.'
  if (code === 'otp_expired' || /expired|invalid/i.test(msg) && /otp|token/i.test(msg)) return 'That code is wrong or has expired. Check the latest email, or send a new code.'
  if (code === 'over_email_send_rate_limit') return 'Too many emails sent. Wait a minute and try again.'
  if (code === 'over_request_rate_limit' || error.status === 429) return 'Too many attempts. Wait a few minutes and try again.'
  if (code === 'weak_password') return 'That password is too weak. Use the suggestion or add more characters.'
  if (code === 'same_password') return 'The new password must be different from the current one.'
  if (code === 'email_address_invalid') return 'Enter a valid email address.'
  if (code === 'user_not_found') return 'No account uses that email.'
  if (error.status && error.status >= 500) return 'KleanAspect sign-in is having trouble right now. Try again in a minute.'
  return msg || 'Something went wrong. Try again.'
}
