import { ApiError, apiFetch } from './api'
import type { Id } from '../types'

// Phone notifications (Web Push). The browser gives this device a push address; the API keeps it
// for the opened profile and sends that day's reminders to it. public/push-sw.js shows them.

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** iPhones only allow notifications for apps added to the Home Screen. */
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

// Which profile turned notifications on for this device (one profile at a time).
const deviceKey = (profileId: Id) => `life-maintenance:push:${profileId}`

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new ApiError('Notifications need the installed app (or the site in Chrome or Edge). Reload the page and try again.', 0)
  return reg
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

/** True when this device gets reminders for this profile. */
export async function pushEnabled(profileId: Id): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return !!sub && localStorage.getItem(deviceKey(profileId)) === sub.endpoint
}

export async function enablePush(profileId: Id): Promise<void> {
  const permission = await Notification.requestPermission()
  if (permission === 'denied') throw new ApiError('Notifications are blocked for this app. Allow them in your phone or browser settings, then try again.', 0)
  if (permission !== 'granted') throw new ApiError('Notifications were not allowed.', 0)
  const reg = await registration()
  const { publicKey } = (await (await apiFetch('/api/push/key')).json()) as { publicKey: string }
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }))
  await apiFetch('/api/push/devices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) })
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (key?.startsWith('life-maintenance:push:')) localStorage.removeItem(key)
  }
  localStorage.setItem(deviceKey(profileId), sub.endpoint)
}

export async function disablePush(profileId: Id): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (sub) {
    await apiFetch('/api/push/devices/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined)
    await sub.unsubscribe()
  }
  localStorage.removeItem(deviceKey(profileId))
}

/** Sends a test notification to this profile's devices. Returns how many got it. */
export async function sendTestPush(): Promise<number> {
  const res = (await (await apiFetch('/api/push/test', { method: 'POST' })).json()) as { sent: number }
  return res.sent
}
