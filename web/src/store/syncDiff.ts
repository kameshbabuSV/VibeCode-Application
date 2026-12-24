import type { AppData, Household, Id, ReminderResolution, Settings, User } from '../types'

// Comparing and merging datasets for sync. Pure functions (no network, no browser APIs).

/** Collections synced record by record, by `id`. */
export const collections = [
  'users',
  'bills',
  'occurrences',
  'subscriptions',
  'payments',
  'vehicles',
  'fuelLogs',
  'maintenance',
  'vehicleDocuments',
  'savingsGoals',
  'savingsTransactions',
  'customReminders',
  'incomes',
  'upiTransactions',
  'merchantMappings',
  'upiImports',
  'budgets',
  'documents',
  'settleEntries',
] as const satisfies readonly (keyof AppData)[]

type RecordChanges = { upsert: unknown[]; delete: Id[] }

export interface ChangeSet {
  account?: { configured: boolean; configuredOn?: string }
  settings?: Settings
  household?: Household
  removeHousehold?: boolean
  reminderResolutions?: { upsert: { id: string; resolution: ReminderResolution }[]; delete: string[] }
  [collection: string]: unknown
}

/** JSON with keys sorted, so the same record always compares equal whatever order its fields were set in. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  )
}

function diffRecords<T extends { id: Id }>(before: T[] = [], after: T[] = []): RecordChanges | null {
  // A collection missing from a copy saved by an older version of the app counts as empty.
  const old = new Map(before.map((r) => [r.id, stable(r)]))
  const upsert = after.filter((r) => old.get(r.id) !== stable(r))
  const kept = new Set(after.map((r) => r.id))
  const del = before.filter((r) => !kept.has(r.id)).map((r) => r.id)
  return upsert.length || del.length ? { upsert, delete: del } : null
}

/** The changes that turn `base` (what the server has) into `next` (what this device has). Null when in step. */
export function diff(base: AppData, next: AppData): ChangeSet | null {
  const changes: ChangeSet = {}
  let any = false
  for (const c of collections) {
    const d = diffRecords(base[c] as { id: Id }[], next[c] as { id: Id }[])
    if (d) {
      changes[c] = d
      any = true
    }
  }
  const res = diffRecords(
    Object.entries(base.reminderResolutions ?? {}).map(([id, resolution]) => ({ id, resolution })),
    Object.entries(next.reminderResolutions ?? {}).map(([id, resolution]) => ({ id, resolution })),
  )
  if (res) {
    changes.reminderResolutions = res as ChangeSet['reminderResolutions']
    any = true
  }
  if (stable(base.settings) !== stable(next.settings)) {
    changes.settings = next.settings
    any = true
  }
  if (stable(base.household) !== stable(next.household)) {
    if (next.household) changes.household = next.household
    else changes.removeHousehold = true
    any = true
  }
  if (base.account.configured !== next.account.configured || base.account.configuredOn !== next.account.configuredOn) {
    changes.account = { configured: next.account.configured, configuredOn: next.account.configuredOn }
    any = true
  }
  return any ? changes : null
}

/** The profile this device acts as. It isn't synced: each device remembers its own choice. */
export function pickCurrentUser(users: User[], household: Household | null, preferred?: Id): Id {
  if (preferred && users.some((u) => u.id === preferred)) return preferred
  const owner = household?.members.find((m) => m.role === 'owner')?.userId
  return users.find((u) => u.id === owner)?.id ?? users[0]?.id ?? ''
}

/** True when two datasets hold the same synced content (ignores which profile each device has open). */
export const sameData = (a: AppData, b: AppData) => diff(a, b) === null

const itemCollections = collections.filter((c) => c !== 'users')

/**
 * A device's first sync: its own copy (made before sync existed, or offline) may hold records the
 * server doesn't have. Those are added, never dropped. Profiles are matched by name, so "Kamesh"
 * set up on two devices stays one profile; the server's settings and household win otherwise.
 * Returns `server` itself when the device holds nothing new.
 */
export function mergeDeviceData(server: AppData, device: AppData): AppData {
  if (!device.account.configured) return server
  if (!server.account.configured) {
    // Nothing on the server yet: this device's data becomes the account's data.
    return { ...device, account: { ...device.account, email: server.account.email || device.account.email } }
  }

  // Same person on both devices → use the server's profile id.
  const byName = new Map(server.users.map((u) => [u.name.trim().toLowerCase(), u.id]))
  const userMap = new Map<Id, Id>()
  for (const u of device.users) {
    const match = byName.get(u.name.trim().toLowerCase())
    if (match && match !== u.id) userMap.set(u.id, match)
  }
  // Ids are random strings, so any field holding a mapped profile id is a reference to it.
  const remap = <T>(record: T): T =>
    userMap.size
      ? (JSON.parse(JSON.stringify(record), (k, v: unknown) => (k !== 'id' && typeof v === 'string' && userMap.has(v) ? userMap.get(v) : v)) as T)
      : record

  let added = false
  const merged: AppData = { ...server }
  for (const c of itemCollections) {
    const have = new Set(((server[c] ?? []) as { id: Id }[]).map((r) => r.id))
    const extra = ((device[c] ?? []) as { id: Id }[]).filter((r) => !have.has(r.id)).map(remap)
    if (extra.length) {
      ;(merged as unknown as Record<string, unknown[]>)[c] = [...((server[c] ?? []) as unknown[]), ...extra]
      added = true
    }
  }
  const newUsers = device.users.filter((u) => !userMap.has(u.id) && !server.users.some((s) => s.id === u.id))
  if (newUsers.length) {
    merged.users = [...server.users, ...newUsers]
    const members = newUsers.map((u) => ({ userId: u.id, role: 'member' as const, status: 'active' as const }))
    merged.household = merged.household
      ? { ...merged.household, members: [...merged.household.members, ...members] }
      : device.household
        ? remap(device.household)
        : null
    added = true
  }
  const resolutions = Object.entries(device.reminderResolutions).filter(([k]) => !(k in server.reminderResolutions))
  if (resolutions.length) {
    merged.reminderResolutions = { ...server.reminderResolutions, ...Object.fromEntries(resolutions) }
    added = true
  }
  if (!added) return server
  const me = userMap.get(device.currentUserId) ?? device.currentUserId
  return { ...merged, currentUserId: merged.users.some((u) => u.id === me) ? me : server.currentUserId }
}
