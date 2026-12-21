import { supabase } from './supabase'

// The C# API. Locally it runs on :5207; on the phone the same address works through
// `adb reverse tcp:5207 tcp:5207`. Override with VITE_API_URL for a hosted API.
export const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:5207').replace(/\/$/, '')

/** True when the app can talk to the API (it needs a Supabase sign-in for the token). */
export const apiAvailable = !!supabase

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** fetch() against the API with the signed-in user's Supabase token attached. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!supabase) throw new ApiError('Sign in with Supabase to use this feature.', 0)
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new ApiError('You are signed out. Sign in again.', 401)
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)
  let res: Response
  try {
    res = await fetch(API_URL + path, { ...init, headers })
  } catch {
    throw new ApiError("Can't reach the server. Check that the API is running.", 0)
  }
  if (!res.ok) {
    let message = `Request failed (${res.status}).`
    try {
      const body = (await res.json()) as { error?: string; detail?: string; title?: string }
      message = body.error ?? body.detail ?? body.title ?? message
    } catch {
      // not JSON
    }
    throw new ApiError(message, res.status)
  }
  return res
}
