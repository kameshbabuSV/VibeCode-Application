import { ArrowLeft, Check, Crown, Delete, Fingerprint, Globe, KeyRound, Lock, LogOut, UserPlus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AvatarPicker, AvatarPreview } from '../components/AvatarPicker'
import { Badge, Button, Card, Field, Input, MoneyInput, Select, cx } from '../components/ui'
import { avatarColors, currencies, currencyInfo, guessCurrency, relationships, timezoneForCurrency } from '../lib/locale'
import { useAuth } from '../store/Auth'
import { BiometricCancelled, biometricAvailable, biometricName, enrolledHere, enrollThisDevice, forgetEnrolled, getAssertion, type BiometricChallenge } from '../lib/biometric'
import { setProfileToken } from '../lib/api'
import { isPin, PinError, type Opened, type ProfileBackend, type ProfileCard } from '../store/profiles'
import { BrandMark, Wordmark } from '../components/Brand'
import type { CurrencyCode } from '../types'

// What people see after signing in: pick your profile and enter its PIN, add yourself as a new
// member, or (on a brand-new login) create the first profile, which becomes the admin.

type Screen =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'list' }
  | { kind: 'create'; owner: boolean }
  | { kind: 'pin'; profile: ProfileCard }
  | { kind: 'set-pin'; profile: ProfileCard; forgot: boolean }
  | { kind: 'offer-biometric'; opened: Opened }

export function ProfileScreens({ backend, remote, onOpened }: { backend: ProfileBackend; remote: boolean; onOpened: (o: Opened, created?: boolean) => void }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' })
  const [profiles, setProfiles] = useState<ProfileCard[]>([])

  const load = useCallback(async () => {
    setScreen({ kind: 'loading' })
    try {
      const list = await backend.list()
      setProfiles(list.profiles)
      setScreen(list.profiles.length ? { kind: 'list' } : { kind: 'create', owner: true })
    } catch (e) {
      setScreen({ kind: 'error', message: e instanceof Error ? e.message : "Couldn't load the profiles." })
    }
  }, [backend])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the list is the point of this screen
    void load()
  }, [load])

  const back = () => setScreen({ kind: 'list' })

  return (
    <Shell>
      {screen.kind === 'loading' && (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <span className="size-6 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
          <p className="text-sm text-slate-500">Loading profiles…</p>
        </div>
      )}
      {screen.kind === 'error' && (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <p className="font-medium text-slate-800">Couldn't load the profiles</p>
          <p className="max-w-sm text-sm text-slate-500">{screen.message}</p>
          <Button onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {screen.kind === 'list' && (
        <Picker
          profiles={profiles}
          remote={remote}
          onPick={(p) => setScreen(p.hasPin ? { kind: 'pin', profile: p } : { kind: 'set-pin', profile: p, forgot: false })}
          onAdd={() => setScreen({ kind: 'create', owner: false })}
        />
      )}
      {screen.kind === 'create' && (
        <CreateProfile
          owner={screen.owner}
          backend={backend}
          onBack={screen.owner ? undefined : back}
          // A brand-new profile on a device with a fingerprint or face check: offer it before going in.
          onOpened={(o) => void biometricAvailable().then((ok) => (ok ? setScreen({ kind: 'offer-biometric', opened: o }) : onOpened(o, true)))}
          existing={profiles.length}
        />
      )}
      {screen.kind === 'offer-biometric' && <OfferBiometric opened={screen.opened} backend={backend} onDone={() => onOpened(screen.opened, true)} />}
      {screen.kind === 'pin' && (
        <EnterPin
          profile={screen.profile}
          backend={backend}
          onBack={back}
          onOpened={onOpened}
          onForgot={() => setScreen({ kind: 'set-pin', profile: screen.profile, forgot: true })}
          onNeedsPin={() => setScreen({ kind: 'set-pin', profile: { ...screen.profile, hasPin: false }, forgot: false })}
        />
      )}
      {screen.kind === 'set-pin' && <SetPin profile={screen.profile} forgot={screen.forgot} backend={backend} onBack={back} onOpened={onOpened} />}
    </Shell>
  )
}

// ---------------------------------------------------------------- Layout

function Shell({ children }: { children: ReactNode }) {
  const { session, logout } = useAuth()
  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <span className="flex min-w-0 items-center gap-2.5">
            <BrandMark className="size-9" />
            <span className="min-w-0">
              <Wordmark className="block" />
              <span className="block truncate text-xs text-slate-500">{session?.email}</span>
            </span>
          </span>
          <Button variant="ghost" size="sm" icon={LogOut} onClick={() => void logout()}>
            Sign out
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  )
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
      <ArrowLeft className="size-4" /> All profiles
    </button>
  )
}

function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
      {children}
    </p>
  )
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')

// ---------------------------------------------------------------- Picker

function Picker({ profiles, remote, onPick, onAdd }: { profiles: ProfileCard[]; remote: boolean; onPick: (p: ProfileCard) => void; onAdd: () => void }) {
  return (
    <div>
      <h1 className="text-center text-2xl font-semibold tracking-tight text-slate-900">Who's using KleanAspect?</h1>
      <p className="mt-1 text-center text-sm text-slate-500">Choose your profile and enter its PIN.</p>
      <ul className="mx-auto mt-8 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-3">
        {profiles.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onPick(p)}
              className="flex w-full flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-5 text-center shadow-sm transition hover:border-brand-300 hover:shadow focus-visible:outline-2 focus-visible:outline-brand-500"
            >
              <AvatarPreview draft={p} />
              <span className="w-full truncate font-medium text-slate-900">{p.name}</span>
              {p.role === 'admin' ? (
                <Badge tone="blue" icon={Crown}>
                  Admin
                </Badge>
              ) : !p.hasPin ? (
                <Badge tone="amber">Set a PIN</Badge>
              ) : (
                <span className="text-xs text-slate-400">Member</span>
              )}
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={onAdd}
            className="flex size-full min-h-36 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 px-3 py-5 text-slate-500 hover:border-brand-400 hover:text-brand-700"
          >
            <UserPlus className="size-7" />
            <span className="text-sm font-medium">Add member</span>
          </button>
        </li>
      </ul>
      <p className="mx-auto mt-6 max-w-md text-center text-xs leading-relaxed text-slate-500">
        New to this home? Tap <span className="font-medium">Add member</span> to create your own profile and PIN with this same login.
        {!remote && ' (Demo sign-in: profiles and PINs are kept in this browser only.)'}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- PIN pad

/** Four dots and a number pad; typing digits on a keyboard works too. Calls onComplete with the 4 digits. */
function PinPad({ onComplete, busy, error, attempt = 0 }: { onComplete: (pin: string) => void; busy?: boolean; error?: string; attempt?: number }) {
  const [pin, setPin] = useState('')
  const [shake, setShake] = useState(false)
  const done = useRef(onComplete)
  useEffect(() => {
    done.current = onComplete
  }, [onComplete])

  // Each failed attempt clears the dots.
  useEffect(() => {
    if (!attempt) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to a failed attempt from the parent
    setPin('')
    setShake(true)
    const t = window.setTimeout(() => setShake(false), 400)
    return () => window.clearTimeout(t)
  }, [attempt])

  const press = useCallback(
    (key: string) => {
      if (busy) return
      setPin((p) => {
        if (key === 'back') return p.slice(0, -1)
        if (p.length >= 4) return p
        const next = p + key
        if (next.length === 4) window.setTimeout(() => done.current(next), 80)
        return next
      })
    },
    [busy],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('back')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [press])

  return (
    <div className="flex flex-col items-center">
      <div className={cx('flex gap-4', shake && 'animate-[shake_0.4s]')} aria-label={`${pin.length} of 4 digits entered`} role="status">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cx('size-4 rounded-full border-2', i < pin.length ? 'border-navy-900 bg-navy-900' : 'border-slate-300')} />
        ))}
      </div>
      <div className="mt-3 min-h-5 text-center text-sm text-rose-600" role="alert">
        {error}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'].map((k) =>
          k === '' ? (
            <span key="blank" />
          ) : (
            <button
              key={k}
              type="button"
              disabled={busy}
              onClick={() => press(k)}
              aria-label={k === 'back' ? 'Delete digit' : k}
              className="flex size-16 items-center justify-center rounded-full bg-white text-xl font-medium text-slate-900 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50"
            >
              {k === 'back' ? <Delete className="size-5 text-slate-500" /> : k}
            </button>
          ),
        )}
      </div>
    </div>
  )
}

function EnterPin({
  profile,
  backend,
  onBack,
  onOpened,
  onForgot,
  onNeedsPin,
}: {
  profile: ProfileCard
  backend: ProfileBackend
  onBack: () => void
  onOpened: (o: Opened) => void
  onForgot: () => void
  onNeedsPin: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState({ message: '', attempt: 0 })
  const [changedAt, setChangedAt] = useState<string>()
  const { session } = useAuth()
  const accountId = session?.accountId ?? ''

  // Fingerprint / face: offered when this device was set up for this profile. The challenge is fetched
  // ahead, so tapping the button goes straight to the device prompt (Safari only allows it right after a tap).
  const [biometric, setBiometric] = useState<string | null>(null)
  const [biometricNote, setBiometricNote] = useState('')
  const ready = useRef<{ challenge: BiometricChallenge; at: number } | null>(null)
  const fetchChallenge = useCallback(async () => {
    const challenge = await backend.biometric.unlockOptions(profile.id)
    ready.current = { challenge, at: Date.now() }
    return challenge
  }, [backend, profile.id])

  const turnedOff = useCallback(() => {
    forgetEnrolled(accountId, profile.id)
    setBiometric(null)
  }, [accountId, profile.id])

  const openWithBiometric = useCallback(
    async (auto = false) => {
      setBusy(true)
      setBiometricNote('')
      try {
        const fresh = ready.current && Date.now() - ready.current.at < 4 * 60_000 ? ready.current.challenge : await fetchChallenge()
        ready.current = null
        const response = await getAssertion(fresh)
        onOpened(await backend.biometric.unlock(profile.id, fresh.state, response))
        return
      } catch (e) {
        if (e instanceof PinError && e.code === 'biometric-removed') {
          turnedOff()
          setBiometricNote(e.message)
          return
        }
        if (!(e instanceof BiometricCancelled)) setBiometricNote(message(e))
        else if (!auto) setBiometricNote('Cancelled. Try again or enter your PIN.')
      } finally {
        setBusy(false)
      }
      void fetchChallenge().catch(() => undefined) // ready for the next tap
    },
    [backend, profile.id, fetchChallenge, onOpened, turnedOff],
  )

  useEffect(() => {
    let alive = true
    void (async () => {
      if (!enrolledHere(accountId, profile.id) || !(await biometricAvailable())) return
      try {
        await fetchChallenge()
      } catch (e) {
        if (alive && e instanceof PinError && e.code === 'biometric-removed') turnedOff()
        return
      }
      if (!alive) return
      setBiometric(biometricName())
      void openWithBiometric(true) // ask straight away; the PIN pad stays there if they cancel
    })()
    return () => {
      alive = false
    }
    // Once per profile screen: asking again on every render would keep re-opening the prompt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, profile.id])

  const submit = async (pin: string) => {
    setBusy(true)
    try {
      onOpened(await backend.unlock(profile.id, pin))
    } catch (e) {
      if (e instanceof PinError && e.code === 'no-pin') return onNeedsPin()
      setFailure((f) => ({ message: message(e), attempt: f.attempt + 1 }))
      if (e instanceof PinError && e.changedAt) setChangedAt(e.changedAt)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <BackLink onClick={onBack} />
      <div className="flex flex-col items-center text-center">
        <AvatarPreview draft={profile} />
        <h1 className="mt-3 text-xl font-semibold text-slate-900">Hi, {profile.name}</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
          <Lock className="size-3.5" /> {biometric ? `Use ${biometric}, or enter your PIN` : 'Enter your 4-digit PIN'}
        </p>
        <div className="mt-6">
          <PinPad onComplete={(pin) => void submit(pin)} busy={busy} error={failure.message} attempt={failure.attempt} />
        </div>
        {biometric && (
          <Button variant="secondary" icon={Fingerprint} className="mt-5" disabled={busy} onClick={() => void openWithBiometric()}>
            Use {biometric}
          </Button>
        )}
        {biometricNote && (
          <p className="mt-3 max-w-xs text-sm text-slate-600" role="status">
            {biometricNote}
          </p>
        )}
        {changedAt && (
          <p className="mt-5 max-w-xs rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
            This profile's PIN was reset on{' '}
            {new Date(changedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}. If that wasn't
            you, use Forgot PIN to choose a new one.
          </p>
        )}
        <button type="button" onClick={onForgot} className="mt-6 text-sm font-medium text-brand-600 hover:text-brand-700">
          Forgot PIN?
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Fingerprint / face, offered after creating a profile

function OfferBiometric({ opened, backend, onDone }: { opened: Opened; backend: ProfileBackend; onDone: () => void }) {
  const { session } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = biometricName()

  const turnOn = async () => {
    setBusy(true)
    setError('')
    try {
      // Turning it on needs the new profile open on the server; the gate sets the same token again on the way in.
      setProfileToken(opened.token ?? null)
      await enrollThisDevice(backend.biometric, session?.accountId ?? '', opened.profile.id)
      onDone()
    } catch (e) {
      setError(e instanceof BiometricCancelled ? '' : message(e))
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-center text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
        <Fingerprint className="size-7" />
      </span>
      <h1 className="mt-4 text-xl font-semibold text-slate-900">Use {name} next time?</h1>
      <p className="mt-2 max-w-sm text-sm text-slate-600">Open your profile on this device without typing the PIN. Your PIN keeps working.</p>
      <p className="mt-2 max-w-sm text-xs text-slate-500">Anyone whose fingerprint or face is saved on this device could open your profile. On a shared phone, choose Not now.</p>
      <ErrorText>{error}</ErrorText>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button variant="secondary" disabled={busy} onClick={onDone}>
          Not now
        </Button>
        <Button icon={Fingerprint} disabled={busy} onClick={() => void turnOn()}>
          Turn on
        </Button>
      </div>
      <p className="mt-4 text-xs text-slate-500">You can change this any time in Settings.</p>
    </div>
  )
}

// ---------------------------------------------------------------- PIN fields (create / reset)

function PinFields({ pin, confirm, onPin, onConfirm }: { pin: string; confirm: string; onPin: (v: string) => void; onConfirm: (v: string) => void }) {
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4)
  const props = { type: 'password', inputMode: 'numeric' as const, autoComplete: 'new-password', maxLength: 4, placeholder: '••••', className: 'tracking-[0.5em]' }
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label="4-digit PIN" hint="You'll enter it each time you open the app.">
        <Input {...props} value={pin} onChange={(e) => onPin(digits(e.target.value))} aria-label="PIN" />
      </Field>
      <Field label="Confirm PIN">
        <Input {...props} value={confirm} onChange={(e) => onConfirm(digits(e.target.value))} aria-label="Confirm PIN" />
      </Field>
    </div>
  )
}

function checkPins(pin: string, confirm: string) {
  if (!isPin(pin)) return 'Enter a PIN of exactly 4 digits.'
  if (pin !== confirm) return 'PIN and Confirm PIN do not match. Please enter the same 4-digit PIN in both fields.'
  return ''
}

// ---------------------------------------------------------------- Create profile

function CreateProfile({
  owner,
  backend,
  existing,
  onBack,
  onOpened,
}: {
  owner: boolean
  backend: ProfileBackend
  existing: number
  onBack?: () => void
  onOpened: (o: Opened) => void
}) {
  const { session } = useAuth()
  const [name, setName] = useState(owner ? (session?.username ?? '') : '')
  const [look, setLook] = useState({ avatar: undefined as string | undefined, color: avatarColors[existing % avatarColors.length] })
  const [salary, setSalary] = useState<number | ''>('')
  const [relationship, setRelationship] = useState('Spouse')
  const [currency, setCurrency] = useState<CurrencyCode>(guessCurrency)
  const [timezone, setTimezone] = useState(() => timezoneForCurrency(currency))
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const info = currencyInfo(currency)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!name.trim()) return setError('Enter the name you want to be called.')
    const pinError = checkPins(pin, confirm)
    if (pinError) return setError(pinError)
    setBusy(true)
    try {
      onOpened(
        await backend.create({
          name: name.trim(),
          avatar: look.avatar,
          color: look.color,
          salary: salary === '' ? undefined : salary,
          relationship: owner ? undefined : relationship,
          pin,
          ...(owner ? { currency, timezone } : {}),
        }),
      )
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }

  return (
    <div>
      {onBack && <BackLink onClick={onBack} />}
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{owner ? 'Set up your profile' : 'Create your profile'}</h1>
      <p className="mt-1 text-sm text-slate-500">
        {owner
          ? "You're the first person on this login, so you'll be its admin. Others in your home can add their own profiles later from the sign-in screen."
          : 'You share this login with your household. Your profile and PIN are your own; things you mark private are only visible to you.'}
      </p>

      <Card className="mt-6">
        <form onSubmit={(e) => void submit(e)} className="space-y-6 p-5 sm:p-6" noValidate>
          <section className="space-y-4">
            <AvatarPicker draft={{ name: name || '?', ...look }} onChange={(p) => setLook((l) => ({ ...l, ...p }))} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Your name" hint="How you'll appear across the app.">
                <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={owner ? 'e.g. Kamesh' : 'e.g. Lekhaa'} />
              </Field>
              {!owner && (
                <Field label="Relationship" hint="To the admin.">
                  <Select value={relationship} onChange={(e) => setRelationship(e.target.value)}>
                    {relationships.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Monthly salary" hint="Optional. Take-home, used for budgeting later.">
                <MoneyInput symbol={info.symbol} value={salary} onChange={setSalary} placeholder="0" />
              </Field>
            </div>
          </section>

          <section className="border-t border-slate-100 pt-6">
            <h2 className="flex items-center gap-2 font-semibold text-slate-900">
              <KeyRound className="size-4 text-slate-400" /> Your PIN
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">Keeps your profile yours on a shared login.</p>
            <div className="mt-4">
              <PinFields pin={pin} confirm={confirm} onPin={setPin} onConfirm={setConfirm} />
            </div>
          </section>

          {owner && (
            <section className="border-t border-slate-100 pt-6">
              <h2 className="flex items-center gap-2 font-semibold text-slate-900">
                <Globe className="size-4 text-slate-400" /> Currency & time zone
              </h2>
              <p className="mt-0.5 text-sm text-slate-500">For the whole household. Reminders are scheduled in this time zone.</p>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Currency">
                  <Select
                    value={currency}
                    onChange={(e) => {
                      const code = e.target.value as CurrencyCode
                      setCurrency(code)
                      setTimezone(timezoneForCurrency(code))
                    }}
                  >
                    {currencies.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.symbol})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Time zone" hint={info.timezones.length > 1 ? `${info.code} spans several zones — pick yours.` : 'Set from your currency.'}>
                  <Select value={timezone} onChange={(e) => setTimezone(e.target.value)} disabled={info.timezones.length === 1}>
                    {info.timezones.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </section>
          )}

          <ErrorText>{error}</ErrorText>
          <div className="flex justify-end">
            <Button type="submit" icon={Check} disabled={busy}>
              {busy ? 'Creating…' : 'Create profile'}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- Set / reset PIN

/**
 * A profile without a PIN (from before PINs) sets one; a forgotten PIN is replaced after the
 * account password is entered again.
 */
function SetPin({ profile, forgot, backend, onBack, onOpened }: { profile: ProfileCard; forgot: boolean; backend: ProfileBackend; onBack: () => void; onOpened: (o: Opened) => void }) {
  const { confirmPassword } = useAuth()
  const [needPassword, setNeedPassword] = useState(forgot)
  const [passwordChecked, setPasswordChecked] = useState(false)
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (checked: boolean) => {
    try {
      onOpened(await backend.setPin(profile.id, pin, checked))
    } catch (e) {
      if (e instanceof PinError && e.code === 'password-required') {
        setNeedPassword(true)
        setError(checked ? 'Enter the password again and retry.' : 'For your security, enter the account password first.')
      } else setError(message(e))
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    const pinError = checkPins(pin, confirm)
    if (pinError) return setError(pinError)
    setBusy(true)
    let checked = passwordChecked
    if (needPassword && !checked) {
      if (!password) {
        setBusy(false)
        return setError('Enter the account password.')
      }
      const failed = await confirmPassword(password)
      if (failed) {
        setBusy(false)
        return setError(failed)
      }
      checked = true
      setPasswordChecked(true)
    }
    await save(checked)
    setBusy(false)
  }

  return (
    <div>
      <BackLink onClick={onBack} />
      <div className="mx-auto max-w-lg">
        <div className="flex items-center gap-3">
          <AvatarPreview draft={profile} size="sm" />
          <div>
            <h1 className="text-xl font-semibold text-slate-900">{forgot ? 'Reset your PIN' : `Set a PIN for ${profile.name}`}</h1>
            <p className="text-sm text-slate-500">
              {forgot ? 'Enter the password of this login, then choose a new PIN.' : 'Profiles now open with a 4-digit PIN. Choose yours.'}
            </p>
          </div>
        </div>
        <Card className="mt-6">
          <form onSubmit={(e) => void submit(e)} className="space-y-5 p-5 sm:p-6" noValidate>
            {needPassword && !passwordChecked && (
              <Field label="Account password" hint="The password you sign in with. Only you can reset your PIN — the admin can't do it for you.">
                <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
              </Field>
            )}
            <PinFields pin={pin} confirm={confirm} onPin={setPin} onConfirm={setConfirm} />
            <ErrorText>{error}</ErrorText>
            <div className="flex justify-end">
              <Button type="submit" icon={Check} disabled={busy}>
                {busy ? 'Saving…' : 'Save PIN and continue'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  )
}
