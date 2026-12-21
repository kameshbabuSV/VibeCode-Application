import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createEmptyData, createMockData, DATA_VERSION } from '../data/mock'
import { todayISO } from '../lib/dates'
import { newId } from '../lib/format'
import { timezoneForCurrency } from '../lib/locale'
import { nextRenewal } from '../lib/recurrence'
import { syncOccurrences } from '../lib/selectors'
import { Navigate } from 'react-router-dom'
import { useAuth } from './Auth'
import { apiAvailable, ApiError } from '../lib/api'
import { deleteReceipt } from '../lib/receipts'
import { fetchData, pushChanges } from './sync'
import { diff, mergeDeviceData } from './syncDiff'
import type {
  AppData,
  CurrencyCode,
  HouseholdMember,
  Bill,
  BillStatus,
  CustomReminder,
  FuelLog,
  MaintenanceRecord,
  SavingsGoal,
  Vehicle,
  VehicleDocument,
  Id,
  ISODate,
  Ownership,
  Payment,
  PaymentMethod,
  ReminderResolution,
  SavingsGoalStatus,
  SavingsTransaction,
  Settings,
  Subscription,
  SubscriptionStatus,
  User,
  ReceiptFile,
  UpiCategory,
  UpiTransaction,
  MerchantMapping,
  ReviewStatus,
} from '../types'

// The mock store stands in for the ASP.NET Core API. Each action maps to an
// endpoint we expect to build (e.g. recordPayment → POST /api/recurring-items/{id}/payments).

// Each login account has its own dataset, like a tenant on the server.
const storageKey = (accountId: Id) => `life-maintenance:mock-data:${accountId}`

export type ProfileInput = Pick<User, 'name' | 'color' | 'avatar' | 'salary' | 'relationship'> & { email?: string }

/** Everything the first-login Configure flow collects. Maps to POST /api/account/setup. */
export interface AccountSetupInput {
  profile: ProfileInput
  currency: CurrencyCode
  timezone: string
  householdName: string
  members: ProfileInput[]
}

export type ResponsibleKind = 'bills' | 'subscriptions' | 'vehicles' | 'savingsGoals'

export type SavingsGoalInput = Omit<SavingsGoal, 'id' | 'createdOn' | 'createdByUserId' | 'status'>
export type VehicleInput = Omit<Vehicle, 'id' | 'createdByUserId'>

export type BillInput = Omit<Bill, 'id' | 'createdOn' | 'createdByUserId'>
export type SubscriptionInput = Omit<Subscription, 'id' | 'createdOn' | 'createdByUserId' | 'priceHistory'>

export interface PaymentInput {
  occurrenceId: Id
  amount: number
  paidOn: ISODate
  method?: PaymentMethod
  paidByUserId: Id
  note?: string
  /** For variable bills: the actual billed amount for this period. */
  actualAmount?: number
  receipt?: ReceiptFile
}

/** A UPI row ready to save (from an import preview or the manual form). */
export type UpiTransactionInput = Omit<UpiTransaction, 'id' | 'createdAt' | 'importBatchId'>

/** Where this device's data stands against the server. "local" = demo sign-in, nothing is synced. */
export type SyncStatus = 'local' | 'synced' | 'saving' | 'offline' | 'error'

export interface SyncInfo {
  status: SyncStatus
  /** Why the last save failed, for "error". */
  message?: string
  /** Try to save / refresh now. */
  retry(): void
}

interface Store {
  today: ISODate
  sync: SyncInfo
  /** The account's full dataset. */
  raw: AppData
  /** Same as `raw`: every profile on a login sees everything in the household. */
  data: AppData
  saveBill(input: BillInput, id?: Id): Id
  setBillStatus(id: Id, status: BillStatus): void
  recordPayment(input: PaymentInput): void
  updateOccurrence(occurrenceId: Id, change: { amountDue?: number; dueDate?: ISODate }): void
  saveSubscription(input: SubscriptionInput, id?: Id): Id
  setSubscriptionStatus(id: Id, status: SubscriptionStatus): void
  /** Permanently removes a subscription and its renewal history. */
  deleteSubscription(id: Id): void
  markRenewed(id: Id, payment: { paidOn: ISODate; amount: number; method?: PaymentMethod; receipt?: ReceiptFile }): void
  /** Attaches (or with null, detaches) a receipt on an existing payment. The payment itself never changes. */
  setPaymentReceipt(paymentId: Id, receipt: ReceiptFile | null): void
  // ---- UPI payments
  /** Saves confirmed rows from a statement import as one batch. Returns how many were saved. */
  importUpiTransactions(fileName: string, rows: UpiTransactionInput[]): number
  addUpiTransaction(input: UpiTransactionInput): void
  /** Changing the category marks it as chosen by the user. */
  updateUpiTransactions(ids: Id[], patch: { category?: UpiCategory; reviewStatus?: ReviewStatus; note?: string }): void
  deleteUpiTransactions(ids: Id[]): void
  /** Remembers merchant → category for future imports, and applies it to rows of that merchant still waiting for review. */
  rememberMerchant(merchantKey: string, category: UpiCategory): void
  updateMerchantMapping(id: Id, patch: Partial<Pick<MerchantMapping, 'category' | 'isActive'>>): void
  deleteMerchantMapping(id: Id): void
  /** Records a contribution or withdrawal. A goal that reaches its target is marked completed. */
  addSavingsTransaction(tx: Omit<SavingsTransaction, 'id'>): void
  /** Creates or edits a goal. `initialSaved` (new goals only) is recorded as an opening contribution. */
  saveSavingsGoal(input: SavingsGoalInput, id?: Id, initialSaved?: number): Id
  /** Records a SIP's latest market value. */
  updateSipValue(id: Id, value: number): void
  saveVehicle(input: VehicleInput, id?: Id): Id
  /** Adding fuel or a service moves the vehicle's odometer forward if the entry's reading is higher. */
  addFuelLog(log: Omit<FuelLog, 'id'>): void
  addMaintenance(record: Omit<MaintenanceRecord, 'id'>): void
  saveVehicleDocument(doc: Omit<VehicleDocument, 'id'>, id?: Id): void
  setGoalStatus(id: Id, status: SavingsGoalStatus): void
  resolveReminder(id: string, resolution: ReminderResolution | null): void
  addCustomReminder(r: Omit<CustomReminder, 'id' | 'ownerUserId'>): void
  updateSettings(patch: Partial<Settings>): void
  switchUser(id: Id): void
  /** First-login setup: creates the owner's profile, member profiles and account preferences. */
  completeSetup(input: AccountSetupInput): void
  /** Edits the current profile. Changing currency also moves the time zone to that currency's default. */
  updateProfile(input: { profile: Partial<Pick<User, 'relationship' | 'email'>> & Pick<User, 'name' | 'avatar' | 'color' | 'salary'>; currency: CurrencyCode }): void
  renameHousehold(name: string): void
  /** Changes who is responsible for a bill, subscription, vehicle or savings goal. */
  setResponsible(kind: ResponsibleKind, id: Id, userId: Id): void
  /** Transfers ownership of a bill, subscription, vehicle or savings goal to another member. */
  setOwner(kind: ResponsibleKind, id: Id, userId: Id): void
  /** Adds a profile to this login (and creates the household if this is the first member). */
  addMember(input: ProfileInput): void
  // Permanent deletes. The UI confirms first and only offers them to the record's owner.
  deleteBill(id: Id): void
  deleteSavingsGoal(id: Id): void
  deleteVehicle(id: Id): void
  deleteFuelLog(id: Id): void
  deleteMaintenance(id: Id): void
  deleteVehicleDocument(id: Id): void
  deleteCustomReminder(id: Id): void
  /** Removes a member's profile from the login. Their items pass to the household owner. */
  removeMember(userId: Id): void
  resetDemo(): void
}

const StoreContext = createContext<Store | null>(null)

/** This device's saved copy of the account's data, if any. */
function readCache(accountId: Id): AppData | null {
  try {
    const raw = localStorage.getItem(storageKey(accountId))
    if (raw) {
      const parsed = JSON.parse(raw) as AppData
      if (parsed.version === DATA_VERSION)
        // Collections added after this data was saved start empty (no reset needed).
        return { ...parsed, upiTransactions: parsed.upiTransactions ?? [], merchantMappings: parsed.merchantMappings ?? [], upiImports: parsed.upiImports ?? [] }
    }
  } catch {
    // corrupt storage — treat as no copy
  }
  return null
}

// The last copy of the data the server confirmed. Comparing it with the current data gives the
// changes still to send, so edits made offline (even across a reload) are sent when back online.
const baseKey = (accountId: Id) => `life-maintenance:synced:${accountId}`

function readBase(accountId: Id): AppData | null {
  try {
    const raw = localStorage.getItem(baseKey(accountId))
    return raw ? (JSON.parse(raw) as AppData) : null
  } catch {
    return null
  }
}

/** How often an open app checks the server for changes made on other devices. */
const REFRESH_MS = 60_000
const RETRY_MS = 15_000

/** Holds the signed-in account's data. Re-mount it (via `key`) when the account changes. */
export function AppStoreProvider({ children }: { children: ReactNode }) {
  const { session, mode } = useAuth()
  const accountId = session?.accountId ?? 'signed-out'
  const email = session?.email ?? ''
  const seed = session?.seed ?? 'empty'
  // Real sign-ins keep their data on the server; the demo sign-in keeps it in this browser only.
  const remote = mode === 'supabase' && apiAvailable && !!session
  const [today] = useState(todayISO)
  const [raw, setRawState] = useState<AppData | null>(() => {
    const cached = readCache(accountId)
    if (remote) return cached
    return cached ?? (seed === 'demo' ? createMockData(today) : createEmptyData(email))
  })
  const [syncState, setSyncState] = useState<{ status: SyncStatus; message?: string }>({ status: remote ? 'synced' : 'local' })
  const [loadError, setLoadError] = useState('')

  /** Actions update the data with a function of the current data (or replace it). */
  const setRaw = useCallback((next: AppData | ((s: AppData) => AppData)) => {
    setRawState((s) => (typeof next === 'function' ? (s ? next(s) : s) : next))
  }, [])

  useEffect(() => {
    if (session && raw) localStorage.setItem(storageKey(accountId), JSON.stringify(raw))
  }, [raw, session, accountId])

  // ---- sync with the server (real sign-ins only)
  // Latest data for the sync callbacks (which run from timers and events, outside render).
  const rawRef = useRef(raw)
  useLayoutEffect(() => {
    rawRef.current = raw
  }, [raw])
  const replaceData = (data: AppData) => {
    rawRef.current = data
    setRawState(data)
  }
  const baseRef = useRef<AppData | null>(remote ? readBase(accountId) : null)
  const busy = useRef(false)
  // Lets syncNow schedule itself again from a timer.
  const again = useRef<() => Promise<void>>(async () => {})
  const timer = useRef<number | undefined>(undefined)

  const setBase = useCallback(
    (data: AppData) => {
      baseRef.current = data
      localStorage.setItem(baseKey(accountId), JSON.stringify(data))
    },
    [accountId],
  )

  const failed = useCallback((e: unknown) => {
    const status = e instanceof ApiError ? e.status : 0
    // No connection, server down, or signed-out token: keep the changes and try again later.
    if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) setSyncState({ status: 'offline' })
    else setSyncState({ status: 'error', message: e instanceof Error ? e.message : 'The server refused the change.' })
  }, [])

  const syncNow = useCallback(async () => {
    if (!remote || busy.current) return
    busy.current = true
    window.clearTimeout(timer.current)
    try {
      // 1. Send this device's changes first, so a refresh never overwrites them.
      const local = rawRef.current
      const base = baseRef.current
      if (local && base) {
        const changes = diff(base, local)
        if (changes) {
          setSyncState({ status: 'saving' })
          await pushChanges(changes)
          setBase(local)
        }
      }
      // 2. Fetch the server's copy (changes from other devices).
      const before = rawRef.current
      const server = await fetchData(before?.currentUserId)
      if (rawRef.current !== before) {
        // Edited while we were fetching: send that first, then refresh again.
        timer.current = window.setTimeout(() => void again.current(), 500)
        return
      }
      if (before && !baseRef.current) {
        // First sync on this device: bring over anything it holds that the server doesn't.
        const merged = mergeDeviceData(server, before)
        setBase(server)
        replaceData(merged)
        if (merged !== server) timer.current = window.setTimeout(() => void again.current(), 0)
      } else {
        setBase(server)
        replaceData(server)
      }
      setLoadError('')
      setSyncState({ status: 'synced' })
    } catch (e) {
      failed(e)
      if (!rawRef.current) setLoadError(e instanceof Error ? e.message : "Couldn't load your data.")
      timer.current = window.setTimeout(() => void again.current(), RETRY_MS)
    } finally {
      busy.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- replaceData only touches a ref and a state setter
  }, [remote, setBase, failed])
  useEffect(() => {
    again.current = syncNow
  }, [syncNow])

  // Load on start, refresh when the app comes back into view or online, and every minute while open.
  useEffect(() => {
    if (!remote) return
    void syncNow()
    const wake = () => document.visibilityState === 'visible' && void syncNow()
    const tick = window.setInterval(wake, REFRESH_MS)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
    }
  }, [remote, syncNow])

  // Save shortly after each change (a burst of edits goes as one batch).
  useEffect(() => {
    if (!remote || !raw || !baseRef.current || raw === baseRef.current) return
    const t = window.setTimeout(() => void syncNow(), 600)
    return () => window.clearTimeout(t)
  }, [raw, remote, syncNow])

  const stamp = () => new Date().toISOString()

  /** Deleting payments (with their bill or subscription) also deletes their receipt files from storage. */
  const deleteReceiptsOf = useCallback(
    (keep: (p: Payment) => boolean) => {
      if (!remote) return
      for (const p of rawRef.current?.payments ?? []) if (p.receipt && !keep(p)) void deleteReceipt(p.receipt).catch(() => undefined)
    },
    [remote],
  )

  const saveBill = useCallback(
    (input: BillInput, id?: Id) => {
      const billId = id ?? newId('b')
      setRaw((s) => {
        const existing = s.bills.find((b) => b.id === billId)
        const bill: Bill = existing
          ? { ...existing, ...input }
          : { ...input, id: billId, createdOn: today, createdByUserId: s.currentUserId }
        const others = s.occurrences.filter((o) => o.billId !== billId)
        const mine = s.occurrences.filter((o) => o.billId === billId)
        return {
          ...s,
          bills: existing ? s.bills.map((b) => (b.id === billId ? bill : b)) : [...s.bills, bill],
          occurrences: [...others, ...syncOccurrences(bill, mine, s.payments, today, !existing)],
        }
      })
      return billId
    },
    [setRaw, today],
  )

  const setBillStatus = useCallback(
    (id: Id, status: BillStatus) => {
      setRaw((s) => {
        const bill = s.bills.find((b) => b.id === id)
        if (!bill) return s
        const next = { ...bill, status }
        const mine = s.occurrences.filter((o) => o.billId === id)
        return {
          ...s,
          bills: s.bills.map((b) => (b.id === id ? next : b)),
          occurrences: [...s.occurrences.filter((o) => o.billId !== id), ...syncOccurrences(next, mine, s.payments, today, false)],
        }
      })
    },
    [setRaw, today],
  )

  const recordPayment = useCallback((input: PaymentInput) => {
    setRaw((s) => {
      const occ = s.occurrences.find((o) => o.id === input.occurrenceId)
      if (!occ) return s
      const payment: Payment = {
        id: newId('p'),
        itemKind: 'bill',
        itemId: occ.billId,
        occurrenceId: occ.id,
        amount: input.amount,
        paidOn: input.paidOn,
        method: input.method,
        paidByUserId: input.paidByUserId,
        note: input.note,
        recordedAt: stamp(),
        receipt: input.receipt,
      }
      const occurrences =
        input.actualAmount !== undefined
          ? s.occurrences.map((o) => (o.id === occ.id ? { ...o, amountDue: input.actualAmount!, estimated: false } : o))
          : s.occurrences
      return { ...s, occurrences, payments: [...s.payments, payment] }
    })
  }, [setRaw])

  const updateOccurrence = useCallback((occurrenceId: Id, change: { amountDue?: number; dueDate?: ISODate }) => {
    setRaw((s) => ({
      ...s,
      occurrences: s.occurrences.map((o) =>
        o.id === occurrenceId
          ? { ...o, ...change, isException: true, estimated: change.amountDue !== undefined ? false : o.estimated }
          : o,
      ),
    }))
  }, [setRaw])

  const saveSubscription = useCallback(
    (input: SubscriptionInput, id?: Id) => {
      const subId = id ?? newId('s')
      setRaw((s) => {
        const existing = s.subscriptions.find((x) => x.id === subId)
        if (existing) {
          const priceHistory =
            existing.price !== input.price
              ? [...existing.priceHistory, { effectiveOn: today, price: input.price }]
              : existing.priceHistory
          return {
            ...s,
            subscriptions: s.subscriptions.map((x) => (x.id === subId ? { ...existing, ...input, priceHistory } : x)),
          }
        }
        const sub: Subscription = {
          ...input,
          id: subId,
          createdOn: today,
          createdByUserId: s.currentUserId,
          priceHistory: [{ effectiveOn: today, price: input.price }],
        }
        return { ...s, subscriptions: [...s.subscriptions, sub] }
      })
      return subId
    },
    [setRaw, today],
  )

  const setSubscriptionStatus = useCallback((id: Id, status: SubscriptionStatus) => {
    setRaw((s) => ({ ...s, subscriptions: s.subscriptions.map((x) => (x.id === id ? { ...x, status } : x)) }))
  }, [setRaw])

  const deleteSubscription = useCallback((id: Id) => {
    deleteReceiptsOf((p) => !(p.itemKind === 'subscription' && p.itemId === id))
    setRaw((s) => ({
      ...s,
      subscriptions: s.subscriptions.filter((x) => x.id !== id),
      payments: s.payments.filter((p) => !(p.itemKind === 'subscription' && p.itemId === id)),
    }))
  }, [setRaw, deleteReceiptsOf])

  const markRenewed = useCallback(
    (id: Id, p: { paidOn: ISODate; amount: number; method?: PaymentMethod; receipt?: ReceiptFile }) => {
      setRaw((s) => {
        const sub = s.subscriptions.find((x) => x.id === id)
        if (!sub) return s
        const payment: Payment = {
          id: newId('p'),
          itemKind: 'subscription',
          itemId: id,
          amount: p.amount,
          paidOn: p.paidOn,
          method: p.method,
          paidByUserId: s.currentUserId,
          recordedAt: stamp(),
          receipt: p.receipt,
        }
        return {
          ...s,
          payments: [...s.payments, payment],
          subscriptions: s.subscriptions.map((x) =>
            x.id === id ? { ...x, nextRenewalDate: nextRenewal(x.nextRenewalDate, x.billingCycle), trialEndsOn: undefined } : x,
          ),
        }
      })
    },
    [setRaw],
  )

  const addSavingsTransaction = useCallback((tx: Omit<SavingsTransaction, 'id'>) => {
    setRaw((s) => {
      const savingsTransactions = [...s.savingsTransactions, { ...tx, id: newId('t') }]
      const saved = savingsTransactions.filter((t) => t.goalId === tx.goalId).reduce((sum, t) => sum + (t.type === 'contribution' ? t.amount : -t.amount), 0)
      const savingsGoals = s.savingsGoals.map((g) => {
        if (g.id !== tx.goalId) return g
        // Goals with a target complete themselves; SIPs (and goals without a target) don't.
        if (g.targetAmount <= 0) return g
        if (g.status === 'active' && saved >= g.targetAmount) return { ...g, status: 'completed' as const }
        if (g.status === 'completed' && saved < g.targetAmount) return { ...g, status: 'active' as const }
        return g
      })
      return { ...s, savingsTransactions, savingsGoals }
    })
  }, [setRaw])

  const saveSavingsGoal = useCallback(
    (input: SavingsGoalInput, id?: Id, initialSaved?: number) => {
      const goalId = id ?? newId('g')
      setRaw((s) => {
        const existing = s.savingsGoals.find((g) => g.id === goalId)
        if (existing) return { ...s, savingsGoals: s.savingsGoals.map((g) => (g.id === goalId ? { ...existing, ...input } : g)) }
        const goal: SavingsGoal = { ...input, id: goalId, status: 'active', createdOn: today, createdByUserId: s.currentUserId }
        const opening: SavingsTransaction[] = initialSaved
          ? [{ id: newId('t'), goalId, type: 'contribution', amount: initialSaved, date: today, byUserId: s.currentUserId, note: 'Already saved when the goal was created' }]
          : []
        if (initialSaved && goal.targetAmount > 0 && initialSaved >= goal.targetAmount) goal.status = 'completed'
        return { ...s, savingsGoals: [...s.savingsGoals, goal], savingsTransactions: [...s.savingsTransactions, ...opening] }
      })
      return goalId
    },
    [setRaw, today],
  )

  const updateSipValue = useCallback(
    (id: Id, value: number) => setRaw((s) => ({ ...s, savingsGoals: s.savingsGoals.map((g) => (g.id === id ? { ...g, currentValue: value, valueUpdatedOn: today } : g)) })),
    [setRaw, today],
  )

  const saveVehicle = useCallback((input: VehicleInput, id?: Id) => {
    const vehicleId = id ?? newId('v')
    setRaw((s) => {
      const existing = s.vehicles.find((v) => v.id === vehicleId)
      if (existing) return { ...s, vehicles: s.vehicles.map((v) => (v.id === vehicleId ? { ...existing, ...input } : v)) }
      return { ...s, vehicles: [...s.vehicles, { ...input, id: vehicleId, createdByUserId: s.currentUserId }] }
    })
    return vehicleId
  }, [setRaw])

  const bumpOdometer = (vehicles: Vehicle[], vehicleId: Id, reading: number) =>
    vehicles.map((v) => (v.id === vehicleId && reading > v.odometer ? { ...v, odometer: reading } : v))

  const addFuelLog = useCallback((log: Omit<FuelLog, 'id'>) => {
    setRaw((s) => ({ ...s, fuelLogs: [...s.fuelLogs, { ...log, id: newId('f') }], vehicles: bumpOdometer(s.vehicles, log.vehicleId, log.odometer) }))
  }, [setRaw])

  const addMaintenance = useCallback((record: Omit<MaintenanceRecord, 'id'>) => {
    setRaw((s) => ({
      ...s,
      maintenance: [...s.maintenance, { ...record, id: newId('m') }],
      vehicles: bumpOdometer(s.vehicles, record.vehicleId, record.odometer),
    }))
  }, [setRaw])

  const saveVehicleDocument = useCallback((doc: Omit<VehicleDocument, 'id'>, id?: Id) => {
    setRaw((s) =>
      id && s.vehicleDocuments.some((d) => d.id === id)
        ? { ...s, vehicleDocuments: s.vehicleDocuments.map((d) => (d.id === id ? { ...d, ...doc } : d)) }
        : { ...s, vehicleDocuments: [...s.vehicleDocuments, { ...doc, id: newId('d') }] },
    )
  }, [setRaw])

  const setGoalStatus = useCallback((id: Id, status: SavingsGoalStatus) => {
    setRaw((s) => ({ ...s, savingsGoals: s.savingsGoals.map((g) => (g.id === id ? { ...g, status } : g)) }))
  }, [setRaw])

  const resolveReminder = useCallback((id: string, resolution: ReminderResolution | null) => {
    setRaw((s) => {
      const next = { ...s.reminderResolutions }
      if (resolution) next[id] = resolution
      else delete next[id]
      return { ...s, reminderResolutions: next }
    })
  }, [setRaw])

  const addCustomReminder = useCallback((r: Omit<CustomReminder, 'id' | 'ownerUserId'>) => {
    setRaw((s) => ({
      ...s,
      customReminders: [...s.customReminders, { ...r, id: newId('c'), ownerUserId: s.currentUserId }],
    }))
  }, [setRaw])

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setRaw((s) => ({ ...s, settings: { ...s.settings, ...patch } }))
  }, [setRaw])

  const switchUser = useCallback((id: Id) => setRaw((s) => ({ ...s, currentUserId: id })), [setRaw])

  const completeSetup = useCallback(
    (input: AccountSetupInput) => {
      setRaw((s) => {
        const ownerId = newId('u')
        const owner: User = { ...input.profile, id: ownerId, email: input.profile.email || s.account.email }
        const members: User[] = input.members.map((m) => ({ ...m, id: newId('u'), email: m.email ?? '' }))
        const householdMembers: HouseholdMember[] = [
          { userId: ownerId, role: 'owner', status: 'active', joinedOn: today },
          ...members.map((m): HouseholdMember => ({ userId: m.id, role: 'member', status: 'active', joinedOn: today })),
        ]
        return {
          ...s,
          account: { ...s.account, configured: true, configuredOn: today },
          currentUserId: ownerId,
          users: [owner, ...members],
          household: members.length
            ? { id: newId('h'), name: input.householdName || 'Our household', contributionModel: 'assigned', members: householdMembers }
            : null,
          settings: { ...s.settings, currency: input.currency, timezone: input.timezone },
        }
      })
    },
    [setRaw, today],
  )

  const addMember = useCallback(
    (input: ProfileInput) => {
      setRaw((s) => {
        const userId = newId('u')
        const member: HouseholdMember = { userId, role: 'member', status: 'active', joinedOn: today }
        const household = s.household
          ? { ...s.household, members: [...s.household.members, member] }
          : {
              id: newId('h'),
              name: 'Our household',
              contributionModel: 'assigned' as const,
              members: [{ userId: s.currentUserId, role: 'owner' as const, status: 'active' as const, joinedOn: today }, member],
            }
        return { ...s, users: [...s.users, { ...input, id: userId, email: input.email ?? '' }], household }
      })
    },
    [setRaw, today],
  )

  const renameHousehold = useCallback((name: string) => {
    setRaw((s) => (s.household ? { ...s, household: { ...s.household, name } } : s))
  }, [setRaw])

  const patchOwnership = useCallback((kind: ResponsibleKind, id: Id, patch: Partial<Ownership>) => {
    setRaw((s) => {
      const fix = <T extends Ownership & { id: Id }>(list: T[]) => list.map((r) => (r.id === id ? { ...r, ...patch } : r))
      switch (kind) {
        case 'bills':
          return { ...s, bills: fix(s.bills) }
        case 'subscriptions':
          return { ...s, subscriptions: fix(s.subscriptions) }
        case 'vehicles':
          return { ...s, vehicles: fix(s.vehicles) }
        case 'savingsGoals':
          return { ...s, savingsGoals: fix(s.savingsGoals) }
      }
    })
  }, [setRaw])

  const setResponsible = useCallback((kind: ResponsibleKind, id: Id, userId: Id) => patchOwnership(kind, id, { responsibleUserId: userId }), [patchOwnership])
  const setOwner = useCallback((kind: ResponsibleKind, id: Id, userId: Id) => patchOwnership(kind, id, { ownerUserId: userId }), [patchOwnership])

  const deleteBill = useCallback((id: Id) => {
    deleteReceiptsOf((p) => !(p.itemKind === 'bill' && p.itemId === id))
    setRaw((s) => ({
      ...s,
      bills: s.bills.filter((b) => b.id !== id),
      occurrences: s.occurrences.filter((o) => o.billId !== id),
      payments: s.payments.filter((p) => !(p.itemKind === 'bill' && p.itemId === id)),
    }))
  }, [setRaw, deleteReceiptsOf])

  const deleteSavingsGoal = useCallback((id: Id) => {
    setRaw((s) => ({
      ...s,
      savingsGoals: s.savingsGoals.filter((g) => g.id !== id),
      savingsTransactions: s.savingsTransactions.filter((t) => t.goalId !== id),
    }))
  }, [setRaw])

  const deleteVehicle = useCallback((id: Id) => {
    setRaw((s) => ({
      ...s,
      vehicles: s.vehicles.filter((v) => v.id !== id),
      fuelLogs: s.fuelLogs.filter((f) => f.vehicleId !== id),
      maintenance: s.maintenance.filter((m) => m.vehicleId !== id),
      vehicleDocuments: s.vehicleDocuments.filter((d) => d.vehicleId !== id),
    }))
  }, [setRaw])

  const deleteFuelLog = useCallback((id: Id) => setRaw((s) => ({ ...s, fuelLogs: s.fuelLogs.filter((f) => f.id !== id) })), [setRaw])
  const deleteMaintenance = useCallback((id: Id) => setRaw((s) => ({ ...s, maintenance: s.maintenance.filter((m) => m.id !== id) })), [setRaw])
  const deleteVehicleDocument = useCallback((id: Id) => setRaw((s) => ({ ...s, vehicleDocuments: s.vehicleDocuments.filter((d) => d.id !== id) })), [setRaw])
  const deleteCustomReminder = useCallback((id: Id) => setRaw((s) => ({ ...s, customReminders: s.customReminders.filter((c) => c.id !== id) })), [setRaw])

  const removeMember = useCallback((userId: Id) => {
    setRaw((s) => {
      if (!s.household) return s
      // Their records stay in the household and pass to the household owner.
      const heir = s.household.members.find((m) => m.role === 'owner' && m.userId !== userId)?.userId ?? s.currentUserId
      const fix = <T extends Ownership>(r: T): T => ({
        ...r,
        ownerUserId: r.ownerUserId === userId ? heir : r.ownerUserId,
        responsibleUserId: r.responsibleUserId === userId ? heir : r.responsibleUserId,
      })
      return {
        ...s,
        users: s.users.filter((u) => u.id !== userId),
        household: { ...s.household, members: s.household.members.filter((m) => m.userId !== userId) },
        bills: s.bills.map(fix),
        subscriptions: s.subscriptions.map(fix),
        vehicles: s.vehicles.map(fix),
        savingsGoals: s.savingsGoals.map(fix),
      }
    })
  }, [setRaw])

  const updateProfile = useCallback((input: { profile: Partial<Pick<User, 'relationship' | 'email'>> & Pick<User, 'name' | 'avatar' | 'color' | 'salary'>; currency: CurrencyCode }) => {
    setRaw((s) => ({
      ...s,
      users: s.users.map((u) => (u.id === s.currentUserId ? { ...u, ...input.profile } : u)),
      settings:
        input.currency === s.settings.currency
          ? s.settings
          : { ...s.settings, currency: input.currency, timezone: timezoneForCurrency(input.currency) },
    }))
  }, [setRaw])

  const setPaymentReceipt = useCallback((paymentId: Id, receipt: ReceiptFile | null) => {
    setRaw((s) => ({ ...s, payments: s.payments.map((p) => (p.id === paymentId ? { ...p, receipt: receipt ?? undefined } : p)) }))
  }, [setRaw])

  // ---- UPI payments

  const importUpiTransactions = useCallback((fileName: string, rows: UpiTransactionInput[]) => {
    if (!rows.length) return 0
    const batchId = newId('ub')
    setRaw((s) => ({
      ...s,
      upiImports: [...s.upiImports, { id: batchId, fileName, importedAt: stamp(), importedByUserId: s.currentUserId, rowCount: rows.length }],
      upiTransactions: [...s.upiTransactions, ...rows.map((r): UpiTransaction => ({ ...r, id: newId('ut'), importBatchId: batchId, createdAt: stamp() }))],
    }))
    return rows.length
  }, [setRaw])

  const addUpiTransaction = useCallback((input: UpiTransactionInput) => {
    setRaw((s) => ({ ...s, upiTransactions: [...s.upiTransactions, { ...input, id: newId('ut'), createdAt: stamp() }] }))
  }, [setRaw])

  const updateUpiTransactions = useCallback((ids: Id[], patch: { category?: UpiCategory; reviewStatus?: ReviewStatus; note?: string }) => {
    const set = new Set(ids)
    setRaw((s) => ({
      ...s,
      upiTransactions: s.upiTransactions.map((t) => {
        if (!set.has(t.id)) return t
        const next = { ...t, ...patch }
        if (patch.category && patch.category !== t.category) {
          next.categorySource = 'manual'
          next.categoryReason = undefined
        }
        return next
      }),
    }))
  }, [setRaw])

  const deleteUpiTransactions = useCallback((ids: Id[]) => {
    const set = new Set(ids)
    setRaw((s) => ({ ...s, upiTransactions: s.upiTransactions.filter((t) => !set.has(t.id)) }))
  }, [setRaw])

  const rememberMerchant = useCallback((merchantKey: string, category: UpiCategory) => {
    setRaw((s) => {
      const now = stamp()
      const existing = s.merchantMappings.find((m) => m.merchantKey === merchantKey)
      const merchantMappings = existing
        ? s.merchantMappings.map((m) => (m.id === existing.id ? { ...m, category, isActive: true, updatedAt: now } : m))
        : [...s.merchantMappings, { id: newId('mm'), merchantKey, category, isActive: true, createdByUserId: s.currentUserId, createdAt: now, updatedAt: now }]
      // The user just stated what this merchant is: settle its rows that were still waiting.
      const upiTransactions = s.upiTransactions.map((t) =>
        t.merchantNormalised === merchantKey && t.reviewStatus === 'needs-review' && t.direction === 'debit'
          ? { ...t, category, categorySource: 'user-mapping' as const, categoryReason: `Your rule for "${merchantKey}"`, reviewStatus: 'confirmed' as const }
          : t,
      )
      return { ...s, merchantMappings, upiTransactions }
    })
  }, [setRaw])

  const updateMerchantMapping = useCallback((id: Id, patch: Partial<Pick<MerchantMapping, 'category' | 'isActive'>>) => {
    setRaw((s) => ({ ...s, merchantMappings: s.merchantMappings.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: stamp() } : m)) }))
  }, [setRaw])

  const deleteMerchantMapping = useCallback((id: Id) => {
    setRaw((s) => ({ ...s, merchantMappings: s.merchantMappings.filter((m) => m.id !== id) }))
  }, [setRaw])

  const resetDemo = useCallback(() => setRaw(seed === 'demo' ? createMockData(today) : createEmptyData(email)), [setRaw, today, seed, email])

  if (!raw) return <LoadingData error={loadError} onRetry={() => void syncNow()} />

  // Every profile on a login sees the whole household, so `data` is simply `raw`.
  const data = raw

  const value: Store = {
    today,
    sync: { ...syncState, retry: () => void syncNow() },
    raw,
    data,
    saveBill,
    setBillStatus,
    recordPayment,
    updateOccurrence,
    saveSubscription,
    setSubscriptionStatus,
    deleteSubscription,
    markRenewed,
    setPaymentReceipt,
    importUpiTransactions,
    addUpiTransaction,
    updateUpiTransactions,
    deleteUpiTransactions,
    rememberMerchant,
    updateMerchantMapping,
    deleteMerchantMapping,
    addSavingsTransaction,
    saveSavingsGoal,
    updateSipValue,
    saveVehicle,
    addFuelLog,
    addMaintenance,
    saveVehicleDocument,
    setGoalStatus,
    resolveReminder,
    addCustomReminder,
    updateSettings,
    switchUser,
    completeSetup,
    updateProfile,
    addMember,
    renameHousehold,
    setResponsible,
    setOwner,
    deleteBill,
    deleteSavingsGoal,
    deleteVehicle,
    deleteFuelLog,
    deleteMaintenance,
    deleteVehicleDocument,
    deleteCustomReminder,
    removeMember,
    resetDemo,
  }
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

/** First load on a device that has no copy of the data yet. */
function LoadingData({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center">
      {error ? (
        <>
          <p className="font-medium text-slate-800">Couldn't load your data</p>
          <p className="max-w-sm text-sm text-slate-500">{error}</p>
          <button type="button" onClick={onRetry} className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white">
            Try again
          </button>
        </>
      ) : (
        <>
          <span className="size-6 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
          <p className="text-sm text-slate-500">Loading your data…</p>
        </>
      )}
    </div>
  )
}

export function useStore(): Store {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside <AppStoreProvider>')
  return ctx
}

export function useUser(id: Id | undefined) {
  const { raw } = useStore()
  return raw.users.find((u) => u.id === id)
}

export function useCurrentUser() {
  const { raw } = useStore()
  return raw.users.find((u) => u.id === raw.currentUserId)!
}

/** Sends accounts that haven't finished first-login setup to /configure. */
export function RequireSetup({ children }: { children: ReactNode }) {
  const { raw } = useStore()
  if (!raw.account.configured || !raw.users.some((u) => u.id === raw.currentUserId)) return <Navigate to="/configure" replace />
  return children
}
