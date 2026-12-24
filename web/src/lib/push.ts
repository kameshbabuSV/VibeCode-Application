import { ApiError, apiFetch } from './api'

// Phone notifications (Web Push). The browser gives this device a push address; the API keeps it for the
// household (not one profile) and sends the household's reminders to it. public/push-sw.js shows them.

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** iPhones only allow notifications for apps added to the Home Screen. */
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

// The push address this device registered with the API (once per phone, for the whole household).
const deviceKey = 'life-maintenance:push-device'
// Set when the person turns notifications off themselves, so the app never turns them back on by itself.
const offKey = 'life-maintenance:push-off'
// This phone leaves amounts out of its notifications (they show on the lock screen).
const hideKey = 'life-maintenance:push-hide-amounts'
// Older versions kept one key per profile.
const oldKeyPrefix = 'life-maintenance:push:'

export const pushTurnedOff = () => localStorage.getItem(offKey) === '1'
export const pushHidesAmounts = () => localStorage.getItem(hideKey) === '1'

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

async function subscription(): Promise<PushSubscription | null> {
  return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null
}

/** True when this device gets the household's reminders. */
export async function pushEnabled(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false
  const sub = await subscription()
  return !!sub && localStorage.getItem(deviceKey) === sub.endpoint
}

/** Shows the browser's "Allow notifications?" question (it must follow a tap). Needs no sign-in. */
export async function askPermission(): Promise<NotificationPermission> {
  return Notification.requestPermission()
}

/** Registers this device for the household's reminders. Needs permission and a signed-in account. */
export async function registerDevice(): Promise<void> {
  const reg = await registration()
  const { publicKey } = (await (await apiFetch('/api/push/key')).json()) as { publicKey: string }
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }))
  await apiFetch('/api/push/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...sub.toJSON(), hideAmounts: pushHidesAmounts() }),
  })
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (key?.startsWith(oldKeyPrefix)) localStorage.removeItem(key)
  }
  localStorage.setItem(deviceKey, sub.endpoint)
  localStorage.removeItem(offKey)
}

/** After sign-in: if notifications are allowed and the person hasn't turned them off, make sure this phone is registered. */
export async function registerIfAllowed(): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted' || pushTurnedOff()) return
  if (await pushEnabled()) return
  await registerDevice()
}

/** The "Turn on" button: asks for permission if needed, then registers. */
export async function enablePush(): Promise<void> {
  const permission = await askPermission()
  if (permission === 'denied') throw new ApiError('Notifications are blocked for this app. Allow them in your phone or browser settings, then try again.', 0)
  if (permission !== 'granted') throw new ApiError('Notifications were not allowed.', 0)
  await registerDevice()
}

export async function disablePush(): Promise<void> {
  const sub = await subscription()
  if (sub) {
    await apiFetch('/api/push/devices/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined)
    await sub.unsubscribe()
  }
  localStorage.removeItem(deviceKey)
  localStorage.setItem(offKey, '1')
}

/** Show or hide amounts in this phone's notifications. */
export async function setHideAmounts(hide: boolean): Promise<void> {
  const sub = await subscription()
  if (sub && localStorage.getItem(deviceKey) === sub.endpoint)
    await apiFetch('/api/push/devices/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint, hideAmounts: hide }) })
  if (hide) localStorage.setItem(hideKey, '1')
  else localStorage.removeItem(hideKey)
}

/** Sends a test notification to this device. Returns 1 when it went out. */
export async function sendTestPush(): Promise<number> {
  const sub = await subscription()
  const res = (await (
    await apiFetch('/api/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub?.endpoint ?? null }) })
  ).json()) as { sent: number }
  return res.sent
}
