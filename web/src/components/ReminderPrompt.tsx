import { BellRing, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { askPermission, isInstalled, isIos, pushSupported, pushTurnedOff, registerDevice, registerIfAllowed } from '../lib/push'
import { useAuth } from '../store/Auth'
import { Button, Card, Modal } from './ui'

// Phone reminders are allowed once per phone, for the whole household (every profile's shared items,
// each one once). The question comes up the first time the app is opened, before signing in.

/** "Not now" hides the question on this phone for this long. */
const SNOOZE_DAYS = 14
const hiddenKey = 'life-maintenance:reminder-prompt-hidden'

const snoozed = () => Number(localStorage.getItem(hiddenKey) ?? 0) > Date.now()
const snooze = () => localStorage.setItem(hiddenKey, String(Date.now() + SNOOZE_DAYS * 24 * 60 * 60 * 1000))

/** True when this phone hasn't been asked yet (or the snooze ran out) and the browser can ask. */
function canAsk(mode: string) {
  return mode === 'supabase' && pushSupported() && Notification.permission === 'default' && !pushTurnedOff() && !snoozed()
}

/** The popup. Allowing asks the browser (it needs this tap) and, when signed in, registers the phone. */
function AllowModal({ signedIn, onDone }: { signedIn: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const later = () => {
    snooze()
    onDone()
  }
  const allow = async () => {
    setBusy(true)
    setError('')
    try {
      const permission = await askPermission()
      if (permission !== 'granted') return later() // they said no to the browser: ask again in two weeks
      if (signedIn) await registerDevice() // otherwise this happens right after they sign in
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      onClose={later}
      title="Get reminders on this phone?"
      description="KleanAspect tells you before bills are due, subscriptions renew and SIPs are debited."
      footer={
        <>
          <Button variant="secondary" onClick={later}>
            Not now
          </Button>
          <Button disabled={busy} onClick={() => void allow()}>
            {busy ? 'Turning on…' : 'Allow notifications'}
          </Button>
        </>
      }
    >
      <ul className="space-y-2 text-sm text-slate-600">
        <li>• Everything due for the household, once a day at the household's reminder time.</li>
        <li>• Each bill once, whoever handles it. Private items stay off phones.</li>
        <li>• Turn it off any time in Settings → Your reminders.</li>
      </ul>
      <p className="mt-3 text-xs text-slate-500">Your phone will ask you to allow notifications next.</p>
      {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
    </Modal>
  )
}

/**
 * Sits at the app's root. Signed out (first open after installing): asks to allow notifications.
 * Signed in: makes sure an allowed phone is registered (sending is on unless turned off in Settings).
 */
export function FirstOpenPrompt() {
  const { mode, session } = useAuth()
  const accountId = session?.accountId
  const [open, setOpen] = useState(() => canAsk(mode))

  useEffect(() => {
    if (mode === 'supabase' && accountId) void registerIfAllowed().catch(() => undefined)
  }, [mode, accountId])

  // Signed in, the dashboard asks instead (so it doesn't cover the product tour).
  if (!open || accountId) return null
  return <AllowModal signedIn={false} onDone={() => setOpen(false)} />
}

type State = 'hidden' | 'offer' | 'install' | 'blocked'

/**
 * On the dashboard, for someone signed in whose phone isn't set up: the same question, or a card when
 * the iPhone needs the Home Screen app or notifications are blocked. `wait` holds it back during the tour.
 */
export function ReminderPrompt({ wait = false }: { wait?: boolean }) {
  const { mode } = useAuth()
  const [state, setState] = useState<State>('hidden')

  useEffect(() => {
    let cancelled = false
    const decide = async (): Promise<State> => {
      if (mode !== 'supabase' || pushTurnedOff()) return 'hidden' // demo mode, or their choice
      if (isIos() && !isInstalled()) return snoozed() ? 'hidden' : 'install'
      if (!pushSupported()) return 'hidden' // nothing they can do here; Settings explains
      if (Notification.permission === 'granted') {
        // Allowed (maybe in the phone's own settings): register quietly. The account may be brand new.
        await registerIfAllowed().catch(() => undefined)
        return 'hidden'
      }
      if (snoozed()) return 'hidden'
      return Notification.permission === 'denied' ? 'blocked' : 'offer'
    }
    void decide().then((s) => !cancelled && setState(s))
    return () => {
      cancelled = true
    }
  }, [mode])

  if (state === 'hidden' || wait) return null
  if (state === 'offer') return <AllowModal signedIn onDone={() => setState('hidden')} />

  const text = {
    install: { title: 'Get reminders on your iPhone', body: 'iPhones only send notifications to apps on the Home Screen. Tap Share → Add to Home Screen, then open KleanAspect from there.' },
    blocked: { title: 'Notifications are blocked', body: 'Allow notifications for KleanAspect in your phone or browser settings, then turn them on in Settings → Your reminders.' },
  }[state]
  const close = () => {
    snooze()
    setState('hidden')
  }

  return (
    <Card className="mb-6 border-brand-200">
      <div className="flex items-start gap-3 px-5 py-4" role="region" aria-label="Phone reminders">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
          <BellRing className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900">{text.title}</p>
          <p className="mt-0.5 text-sm text-slate-600">{text.body}</p>
          <div className="mt-3">
            <Button size="sm" variant="ghost" onClick={close}>
              Not now
            </Button>
          </div>
        </div>
        <button type="button" onClick={close} aria-label="Close" className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <X className="size-4" />
        </button>
      </div>
    </Card>
  )
}
