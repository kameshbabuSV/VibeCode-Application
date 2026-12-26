import { Fingerprint, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  BiometricCancelled,
  biometricAvailable,
  biometricName,
  enrolledHere,
  enrollThisDevice,
  forgetEnrolled,
  type BiometricDevice,
} from '../lib/biometric'
import { formatDate } from '../lib/dates'
import { useAuth } from '../store/Auth'
import { useProfileSession } from '../store/ProfileGate'
import { Button, Card, CardHeader } from './ui'

/**
 * Settings → open your profile with a fingerprint or face on this device instead of the PIN.
 * Only shown on devices that have such a check. Lists the other devices set up for this profile.
 */
export function BiometricCard() {
  const { session } = useAuth()
  const { profileId, backend } = useProfileSession()
  const accountId = session?.accountId ?? ''
  const [available, setAvailable] = useState(false)
  const [here, setHere] = useState(() => enrolledHere(accountId, profileId))
  const [devices, setDevices] = useState<BiometricDevice[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const name = biometricName()

  const load = useCallback(async () => {
    try {
      const list = await backend.biometric.devices(profileId)
      setDevices(list)
      // Removed from another device: this one can't use it any more.
      const mine = enrolledHere(accountId, profileId)
      if (mine && !list.some((d) => d.id === mine.deviceId)) {
        forgetEnrolled(accountId, profileId)
        setHere(null)
      }
    } catch {
      setDevices([])
    }
  }, [backend, profileId, accountId])

  useEffect(() => {
    let alive = true
    void biometricAvailable().then((ok) => {
      if (!alive) return
      setAvailable(ok)
      void load()
    })
    return () => {
      alive = false
    }
  }, [load])

  const turnOn = async () => {
    setBusy(true)
    setNote('')
    try {
      await enrollThisDevice(backend.biometric, accountId, profileId)
      setHere(enrolledHere(accountId, profileId))
      setNote(`Done. Next time, use ${name} to open your profile.`)
      await load()
    } catch (e) {
      setNote(e instanceof BiometricCancelled ? 'Cancelled. Nothing was changed.' : e instanceof Error ? e.message : "Couldn't turn it on. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const remove = async (deviceId: string) => {
    setBusy(true)
    setNote('')
    try {
      await backend.biometric.remove(profileId, deviceId)
      if (here?.deviceId === deviceId) {
        forgetEnrolled(accountId, profileId)
        setHere(null)
      }
      await load()
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't remove it. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const others = (devices ?? []).filter((d) => d.id !== here?.deviceId)
  if (!available && !others.length) return null

  return (
    <Card>
      <CardHeader title="Fingerprint or face unlock" icon={Fingerprint} subtitle="Open your profile without typing the PIN. Your PIN keeps working." />
      <div className="space-y-4 px-5 py-4">
        {available && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-800">{here ? `On for this device (${name})` : `Use ${name} on this device`}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Anyone whose fingerprint or face is saved on this device could open your profile. On a shared phone, leave it off.
              </p>
            </div>
            {here ? (
              <Button variant="secondary" disabled={busy} onClick={() => void remove(here.deviceId)}>
                Turn off
              </Button>
            ) : (
              <Button icon={Fingerprint} disabled={busy} onClick={() => void turnOn()}>
                Turn on
              </Button>
            )}
          </div>
        )}
        {note && (
          <p className="text-sm text-slate-600" role="status">
            {note}
          </p>
        )}
        {others.length > 0 && (
          <div>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Other devices that can open your profile</p>
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {others.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-slate-800">{d.deviceName}</p>
                    <p className="text-xs text-slate-500">
                      Added {formatDate(d.createdAt.slice(0, 10))}
                      {d.lastUsedAt ? ` · last used ${formatDate(d.lastUsedAt.slice(0, 10))}` : ''}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" icon={Trash2} disabled={busy} onClick={() => void remove(d.id)} aria-label={`Remove ${d.deviceName}`}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-slate-500">Lost a phone? Remove it here.</p>
          </div>
        )}
      </div>
    </Card>
  )
}
