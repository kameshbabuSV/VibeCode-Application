import { createEmptyData, createMockData, DATA_VERSION } from '../data/mock'
import { ApiError, apiFetch } from '../lib/api'
import { newId } from '../lib/format'
import type { AppData, CurrencyCode, HouseholdMember, Id, ISODate, ProfileRole, User } from '../types'
import type { ProfileInput } from './AppStore'

// Profiles on a login. Everyone in the home signs in with the same email and password, then
// picks their own profile and enters its 4-digit PIN. The first profile is the admin.
// Real logins keep profiles and PINs on the server; the demo sign-in keeps them in this browser.

// ---------------------------------------------------------------- Local copies of the data

/** This device's copy of the data. Real logins keep one per profile (each sees different private items). */
export const cacheKey = (accountId: Id, profileId?: Id) => `life-maintenance:mock-data:${accountId}${profileId ? `:${profileId}` : ''}`
/** The last copy the server confirmed (real logins only). */
export const baseKey = (accountId: Id, profileId?: Id) => `life-maintenance:synced:${accountId}${profileId ? `:${profileId}` : ''}`

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null // corrupt storage: treat as no copy
  }
}

export function readCache(key: string): AppData | null {
  const parsed = readJson<AppData>(key)
  if (!parsed || parsed.version !== DATA_VERSION) return null
  return withNewCollections(parsed)
}

/** Collections added after a copy was saved start empty (no reset needed). */
function withNewCollections(parsed: AppData): AppData {
  return {
    ...parsed,
    upiTransactions: parsed.upiTransactions ?? [],
    merchantMappings: parsed.merchantMappings ?? [],
    upiImports: parsed.upiImports ?? [],
    budgets: parsed.budgets ?? [],
    documents: parsed.documents ?? [],
    settleEntries: parsed.settleEntries ?? [],
    incomes: parsed.incomes ?? [],
  }
}

export function readBase(key: string): AppData | null {
  const parsed = readJson<AppData>(key)
  return parsed && withNewCollections(parsed)
}

// ---------------------------------------------------------------- Roles and privacy

/** Profiles saved before roles existed: the household owner (or the first profile) is the admin. */
export function roleOf(user: User, data: Pick<AppData, 'users' | 'household'>): ProfileRole {
  if (user.role) return user.role
  if (data.users.some((u) => u.role === 'admin')) return 'member'
  const owner = data.household?.members.find((m) => m.role === 'owner')?.userId
  const admin = owner && data.users.some((u) => u.id === owner) ? owner : data.users[0]?.id
  return user.id === admin ? 'admin' : 'member'
}

/** The data as one profile may see it: other people's private records (and what hangs off them) left out. */
export function visibleTo(d: AppData, me: Id): AppData {
  const hidden = (r: { isPrivate?: boolean }, owner: Id) => !!r.isPrivate && owner !== me
  const bills = new Set(d.bills.filter((b) => hidden(b, b.ownerUserId)).map((b) => b.id))
  const subs = new Set(d.subscriptions.filter((s) => hidden(s, s.ownerUserId)).map((s) => s.id))
  const vehicles = new Set(d.vehicles.filter((v) => hidden(v, v.ownerUserId)).map((v) => v.id))
  const goals = new Set(d.savingsGoals.filter((g) => hidden(g, g.ownerUserId)).map((g) => g.id))
  const reminders = d.customReminders.some((c) => hidden(c, c.ownerUserId))
  const upi = d.upiTransactions.some((t) => hidden(t, t.paidByUserId))
  const docs = d.documents.some((x) => hidden(x, x.ownerUserId))
  const incomes = d.incomes.some((x) => hidden(x, x.ownerUserId))
  if (!bills.size && !subs.size && !vehicles.size && !goals.size && !reminders && !upi && !docs && !incomes) return d
  return {
    ...d,
    bills: d.bills.filter((b) => !bills.has(b.id)),
    occurrences: d.occurrences.filter((o) => !bills.has(o.billId)),
    subscriptions: d.subscriptions.filter((s) => !subs.has(s.id)),
    payments: d.payments.filter((p) => !(p.itemKind === 'bill' ? bills : subs).has(p.itemId)),
    vehicles: d.vehicles.filter((v) => !vehicles.has(v.id)),
    fuelLogs: d.fuelLogs.filter((f) => !vehicles.has(f.vehicleId)),
    maintenance: d.maintenance.filter((m) => !vehicles.has(m.vehicleId)),
    vehicleDocuments: d.vehicleDocuments.filter((x) => !vehicles.has(x.vehicleId)),
    savingsGoals: d.savingsGoals.filter((g) => !goals.has(g.id)),
    savingsTransactions: d.savingsTransactions.filter((t) => !goals.has(t.goalId)),
    customReminders: d.customReminders.filter((c) => !hidden(c, c.ownerUserId)),
    upiTransactions: d.upiTransactions.filter((t) => !hidden(t, t.paidByUserId)),
    documents: d.documents.filter((x) => !hidden(x, x.ownerUserId)),
    incomes: d.incomes.filter((x) => !hidden(x, x.ownerUserId)),
  }
}

// ---------------------------------------------------------------- Backends

/** What the profile picker shows. */
export interface ProfileCard {
  id: Id
  name: string
  color: string
  avatar?: string
  role: ProfileRole
  hasPin: boolean
}

/** A profile opened on this device. `token` goes with every API request (real logins only). */
export interface Opened {
  profile: ProfileCard
  token?: string
}

export type PinErrorCode = 'wrong-pin' | 'locked' | 'no-pin' | 'password-required' | 'name-taken' | 'invalid' | 'not-found' | 'offline' | 'other'

export class PinError extends Error {
  code: PinErrorCode
  /** For a wrong PIN: when this profile's PIN was last reset, if ever (so its owner notices a reset that wasn't theirs). */
  changedAt?: string
  constructor(code: PinErrorCode, message: string, changedAt?: string) {
    super(message)
    this.code = code
    this.changedAt = changedAt
  }
}

export interface NewProfileInput extends ProfileInput {
  pin: string
  /** First profile only. */
  currency?: CurrencyCode
  timezone?: string
}

export interface ProfileBackend {
  list(): Promise<{ configured: boolean; profiles: ProfileCard[] }>
  /** The first profile on a login becomes the admin; later ones are members. */
  create(input: NewProfileInput): Promise<Opened>
  unlock(id: Id, pin: string): Promise<Opened>
  /**
   * "Forgot PIN" (or a first PIN for an older profile): sets the profile's PIN and opens it.
   * `passwordChecked`: the account password was just re-entered on this device. Nobody, the admin
   * included, can set another person's PIN for them.
   */
  setPin(id: Id, pin: string, passwordChecked: boolean): Promise<Opened>
}

/** Real logins: change the open profile's own PIN (the server checks the current one). */
export async function changePinRemote(id: Id, currentPin: string, pin: string): Promise<void> {
  await call(`/api/profiles/${encodeURIComponent(id)}/pin`, { pin, currentPin })
}

export const isPin = (pin: string) => /^\d{4}$/.test(pin)

const codes: PinErrorCode[] = ['wrong-pin', 'locked', 'no-pin', 'password-required', 'name-taken', 'invalid', 'not-found']

async function call<T>(path: string, body?: unknown): Promise<T> {
  try {
    const res = await apiFetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return (await res.json()) as T
  } catch (e) {
    if (e instanceof ApiError) {
      const code = codes.find((c) => c === e.code) ?? (e.status === 0 ? 'offline' : 'other')
      const changedAt = typeof e.detail?.pinChangedAt === 'string' ? e.detail.pinChangedAt : undefined
      throw new PinError(code, e.message, changedAt)
    }
    throw e
  }
}

/** Real logins: the API keeps profiles and checks PINs (and locks a profile after 5 wrong tries). */
export const remoteProfiles: ProfileBackend = {
  list: () => call('/api/profiles'),
  create: (input) => call('/api/profiles', { ...input, id: newId('u') }),
  unlock: (id, pin) => call(`/api/profiles/${encodeURIComponent(id)}/unlock`, { pin }),
  setPin: (id, pin) => call(`/api/profiles/${encodeURIComponent(id)}/pin`, { pin }),
}

/** Demo sign-in only. Not real security (it all lives in this browser), but it behaves like the real thing. */
export async function hashPin(accountId: Id, userId: Id, pin: string): Promise<string> {
  // Kept from the app's first name: changing it would invalidate every PIN already set in the demo.
  const text = `life-maintenance-pin:${accountId}:${userId}:${pin}`
  if (globalThis.crypto?.subtle) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  let h = 0 // pages served over plain http on another device have no crypto.subtle
  for (const ch of text) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0
  return `weak-${h}`
}

/** Demo sign-in: profiles live in the same browser copy of the data as everything else. */
export function localProfiles(opts: { accountId: Id; email: string; seed: 'demo' | 'empty'; today: ISODate }): ProfileBackend {
  const key = cacheKey(opts.accountId)
  const load = () => readCache(key) ?? (opts.seed === 'demo' ? createMockData(opts.today) : createEmptyData(opts.email))
  const save = (d: AppData) => localStorage.setItem(key, JSON.stringify(d))
  const card = (u: User, d: AppData): ProfileCard => ({ id: u.id, name: u.name, color: u.color, avatar: u.avatar, role: roleOf(u, d), hasPin: !!u.pinHash })
  const failures = new Map<Id, { count: number; until: number }>()

  return {
    async list() {
      const d = load()
      return { configured: d.account.configured, profiles: d.users.map((u) => card(u, d)) }
    },
    async create(input) {
      const d = load()
      const name = input.name.trim()
      if (d.users.some((u) => u.name.trim().toLowerCase() === name.toLowerCase()))
        throw new PinError('name-taken', `There is already a profile called ${name}. Pick it from the list instead.`)
      const id = newId('u')
      const first = d.users.length === 0
      const { pin, currency, timezone, ...profile } = input
      const user: User = { ...profile, name, id, email: first ? d.account.email : (profile.email ?? ''), role: first ? 'admin' : 'member', hasPin: true, pinHash: await hashPin(opts.accountId, id, pin) }
      const today = opts.today
      let next: AppData = { ...d, users: [...d.users, user] }
      if (first) {
        next = {
          ...next,
          account: { ...d.account, configured: true, configuredOn: d.account.configuredOn ?? today },
          settings: { ...d.settings, ...(currency ? { currency } : {}), ...(timezone ? { timezone } : {}) },
        }
      } else {
        const member: HouseholdMember = { userId: id, role: 'member', status: 'active', joinedOn: today }
        const admin = d.users.find((u) => roleOf(u, d) === 'admin') ?? d.users[0]
        next.household = d.household
          ? { ...d.household, members: [...d.household.members, member] }
          : { id: newId('h'), name: 'Our household', contributionModel: 'assigned', members: [{ userId: admin.id, role: 'owner', status: 'active', joinedOn: today }, member] }
      }
      save(next)
      return { profile: card(user, next) }
    },
    async unlock(id, pin) {
      const d = load()
      const user = d.users.find((u) => u.id === id)
      if (!user) throw new PinError('not-found', 'That profile no longer exists.')
      if (!user.pinHash) throw new PinError('no-pin', `${user.name} has no PIN yet. Set one to continue.`)
      const f = failures.get(id) ?? { count: 0, until: 0 }
      if (f.until > Date.now()) throw new PinError('locked', `Too many wrong PINs. Try again in ${Math.ceil((f.until - Date.now()) / 60_000)} minutes, or use "Forgot PIN".`)
      if ((await hashPin(opts.accountId, id, pin)) !== user.pinHash) {
        f.count++
        if (f.count >= 5) {
          failures.set(id, { count: 0, until: Date.now() + 15 * 60_000 })
          throw new PinError('locked', 'Too many wrong PINs. Try again in 15 minutes, or use "Forgot PIN".')
        }
        failures.set(id, f)
        const left = 5 - f.count
        throw new PinError('wrong-pin', `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`, user.pinChangedAt)
      }
      failures.delete(id)
      return { profile: card(user, d) }
    },
    async setPin(id, pin, passwordChecked) {
      const d = load()
      const user = d.users.find((u) => u.id === id)
      if (!user) throw new PinError('not-found', 'That profile no longer exists.')
      // Profiles from before PINs may set one straight away; changing a PIN needs the password.
      if (user.pinHash && !passwordChecked) throw new PinError('password-required', 'Enter the account password to set a new PIN.')
      const pinHash = await hashPin(opts.accountId, id, pin)
      const pinChangedAt = user.pinHash ? new Date().toISOString() : user.pinChangedAt
      const next = { ...d, users: d.users.map((u) => (u.id === id ? { ...u, pinHash, pinChangedAt, hasPin: true } : u)) }
      save(next)
      failures.delete(id)
      return { profile: card({ ...user, pinHash }, next) }
    },
  }
}
