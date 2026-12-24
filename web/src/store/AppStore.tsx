import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createEmptyData, createMockData } from '../data/mock'
import { addDays, todayISO } from '../lib/dates'
import { autoInstalmentId, autoInstalments } from '../lib/sip'
import { newId } from '../lib/format'
import { timezoneForCurrency } from '../lib/locale'
import { nextRenewal } from '../lib/recurrence'
import { syncOccurrences } from '../lib/selectors'
import { canSetUpiFor, owerFor } from '../lib/settle'
import { useAuth } from './Auth'
import { apiAvailable, ApiError } from '../lib/api'
import { deleteReceipt } from '../lib/receipts'
import { fetchData, pushChanges } from './sync'
import { diff, mergeDeviceData } from './syncDiff'
import { useProfileSession } from './ProfileGate'
import { baseKey, cacheKey, changePinRemote, hashPin, PinError, readBase, readCache, visibleTo } from './profiles'
import type {
  ProfileAppearance,
  HouseholdDocument,
  AppData,
  CurrencyCode,
  DashboardScope,
  Bill,
  BillStatus,
  CustomReminder,
  Income,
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
  SettleEntry,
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

// Holds the opened profile's data. Real logins sync it with the API (see sync.ts); the demo
// sign-in keeps it in this browser.

export type ProfileInput = Pick<User, 'name' | 'color' | 'avatar' | 'salary' | 'relationship'> & { email?: string }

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
  /** Settle up: the member who owes the payer for this payment. */
  onBehalfOfUserId?: Id
}

/** A Settle up line as entered in a form. */
export type SettleEntryInput = Omit<SettleEntry, 'id' | 'createdByUserId' | 'createdAt' | 'query'>
/** 'se:<entry id>' or 'p:<payment id>' (see lib/settle). */
export type OwingKey = string

/** A UPI row ready to save (from an import preview or the manual form). */
export type DocumentInput = Omit<HouseholdDocument, 'id' | 'createdOn'>
export type IncomeInput = Omit<Income, 'id' | 'createdOn' | 'ownerUserId'>
export type UpiTransactionInput = Omit<UpiTransaction, 'id' | 'createdAt' | 'importBatchId'>
/** An imported row, plus who it was for (when that's someone other than the payer it goes to Settle up). */
export type UpiImportRow = UpiTransactionInput & { forUserId?: Id }

/** Sets who UPI payments were for: adds, re-points or removes their Settle up entries. */
function applyUpiFor(s: AppData, ids: Id[], forUserId: Id, now: string) {
  const set = new Set(ids)
  const removed: SettleEntry[] = []
  let entries = s.settleEntries
  let changed = 0
  for (const t of s.upiTransactions) {
    if (!set.has(t.id) || !canSetUpiFor(t)) continue
    const existing = entries.find((e) => e.upiTransactionId === t.id && e.kind === 'expense')
    if (forUserId === t.paidByUserId) {
      if (!existing) continue
      removed.push(existing)
      entries = entries.filter((e) => e.id !== existing.id)
    } else if (existing) {
      if (existing.forUserId === forUserId) continue
      // A different person is a new claim, so a query on the old one no longer applies.
      entries = entries.map((e) => (e.id === existing.id ? { ...e, forUserId, query: undefined } : e))
    } else {
      entries = [...entries, upiSettleEntry(t, forUserId, s.currentUserId, now)]
    }
    changed++
  }
  return { entries, removed, changed }
}

/** The Settle up entry for a UPI payment made for someone else. */
function upiSettleEntry(t: UpiTransaction, forUserId: Id, createdBy: Id, now: string): SettleEntry {
  return {
    id: newId('se'),
    kind: 'expense',
    title: t.merchantNormalised || t.merchantRaw,
    amount: t.amount,
    date: t.date,
    paidByUserId: t.paidByUserId,
    forUserId,
    method: 'upi',
    note: t.upiReference ? `UPI ref ${t.upiReference}` : undefined,
    createdByUserId: createdBy,
    createdAt: now,
    upiTransactionId: t.id,
  }
}

/** Where this device's data stands against the server. "local" = demo sign-in, nothing is synced. */
/**
 * Keeps a copy in this browser. If storage is full, the app carries on: the copy in memory and the
 * server still have everything, only reopening the app offline would show older data.
 */
function keepCopy(key: string, data: AppData) {
  try {
    localStorage.setItem(key, JSON.stringify(data))
  } catch (e) {
    console.warn(`Couldn't keep a copy in this browser (${key})`, e)
  }
}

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
  /** The login's data as the opened profile may see it (other people's private items left out). */
  raw: AppData
  /** Same as `raw`. */
  data: AppData
  /** The admin (the login's first profile) manages people and household settings. */
  isAdmin: boolean
  /** Back to the profile picker. */
  switchProfile(): void
  /** This profile's dashboard focus (kept on this device). */
  dashboardScope: DashboardScope
  setDashboardScope(scope: DashboardScope): void
  /** Changes the open profile's own PIN. Throws PinError("wrong-pin") if the current PIN is wrong. */
  changeMyPin(currentPin: string, pin: string): Promise<void>
  saveBill(input: BillInput, id?: Id): Id
  setBillStatus(id: Id, status: BillStatus): void
  recordPayment(input: PaymentInput): void
  updateOccurrence(occurrenceId: Id, change: { amountDue?: number; dueDate?: ISODate; minimumDue?: number }): void
  saveSubscription(input: SubscriptionInput, id?: Id): Id
  setSubscriptionStatus(id: Id, status: SubscriptionStatus): void
  /** Permanently removes a subscription and its renewal history. */
  deleteSubscription(id: Id): void
  markRenewed(id: Id, payment: { paidOn: ISODate; amount: number; method?: PaymentMethod; receipt?: ReceiptFile; paidByUserId?: Id; onBehalfOfUserId?: Id }): void
  /** Attaches (or with null, detaches) a receipt on an existing payment. The payment itself never changes. */
  setPaymentReceipt(paymentId: Id, receipt: ReceiptFile | null): void
  // ---- UPI payments
  /** Saves confirmed rows from a statement import as one batch. Returns how many were saved. */
  importUpiTransactions(fileName: string, rows: UpiImportRow[]): number
  addUpiTransaction(input: UpiTransactionInput): void
  /** Changing the category marks it as chosen by the user. Only the payer can make a row private. */
  updateUpiTransactions(ids: Id[], patch: { category?: UpiCategory; reviewStatus?: ReviewStatus; note?: string; isPrivate?: boolean }): void
  deleteUpiTransactions(ids: Id[]): void
  /** Records a UPI payment as the payment of a bill period or a subscription renewal. */
  linkUpiPayment(txId: Id, target: { kind: 'bill'; occurrenceId: Id } | { kind: 'subscription'; subscriptionId: Id }): void
  /** "Not a bill payment": stop suggesting matches for these UPI payments. */
  dismissUpiMatches(ids: Id[]): void
  /** Sets monthly budgets; a limit of 0 removes that budget. No category = all spending. */
  saveBudgets(entries: { category?: UpiCategory; monthlyLimit: number }[]): void
  saveDocument(input: DocumentInput, id?: Id): Id
  deleteDocument(id: Id): void
  saveIncome(input: IncomeInput, id?: Id): Id
  deleteIncome(id: Id): void
  /** Settle up: add or edit a "paid on behalf" or a settle-up payment. Editing clears any query on it. */
  saveSettleEntry(input: SettleEntryInput, id?: Id): Id
  deleteSettleEntry(id: Id): void
  /** The member who owes says a line is wrong; it stops counting until cleared. */
  queryOwing(key: OwingKey, reason: string): void
  /** The payer confirms the line, or the member who raised the query withdraws it. */
  clearOwingQuery(key: OwingKey): void
  /** Who owes the payer for a bill or subscription payment (undefined: nobody). Clears any query. */
  setPaymentOnBehalf(paymentId: Id, userId: Id | undefined): void
  /** Settle up from imported UPI payments: each eligible row becomes "paid on behalf of" `owedBy`. */
  /** Who each UPI payment was for. Someone other than the payer → a Settle up entry; the payer → no entry. */
  setUpiFor(ids: Id[], forUserId: Id): number
  /** Record money received from a member as them paying you back. */
  recordUpiRepayment(txId: Id, fromUserId: Id): void
  /** Remembers merchant → category for future imports, and applies it to rows of that merchant still waiting for review. */
  rememberMerchant(merchantKey: string, category: UpiCategory): void
  updateMerchantMapping(id: Id, patch: Partial<Pick<MerchantMapping, 'category' | 'isActive'>>): void
  deleteMerchantMapping(id: Id): void
  /** Records a contribution or withdrawal. A goal that reaches its target is marked completed. */
  addSavingsTransaction(tx: Omit<SavingsTransaction, 'id'>): void
  /** Removes one entry, e.g. an automatic instalment whose debit failed. */
  deleteSavingsTransaction(id: Id): void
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
  /** Edits the current profile. The admin may also change the currency (which moves the time zone to that currency's default). */
  /** The open profile has finished or skipped the product tour. */
  markTourSeen(): void
  /** The opened profile's reminder choices (time, lock-screen amounts, email). */
  updateReminderPrefs(patch: Partial<Pick<User, 'reminderTime' | 'hideNotificationAmounts' | 'emailDigest'>>): void
  /** Saves the current person's look; it follows them to every device. */
  setAppearance(appearance: ProfileAppearance): void
  updateProfile(input: { profile: Partial<Pick<User, 'relationship' | 'email' | 'upiId'>> & Pick<User, 'name' | 'avatar' | 'color' | 'salary'>; currency: CurrencyCode }): void
  renameHousehold(name: string): void
  /** Changes who is responsible for a bill, subscription, vehicle or savings goal (not for private ones). */
  setResponsible(kind: ResponsibleKind, id: Id, userId: Id): void
  /** Transfers ownership of a bill, subscription, vehicle or savings goal to another member. */
  setOwner(kind: ResponsibleKind, id: Id, userId: Id): void
  // Permanent deletes. The UI confirms first and only offers them to the record's owner.
  deleteBill(id: Id): void
  deleteSavingsGoal(id: Id): void
  deleteVehicle(id: Id): void
  deleteFuelLog(id: Id): void
  deleteMaintenance(id: Id): void
  deleteVehicleDocument(id: Id): void
  deleteCustomReminder(id: Id): void
  /** Admin only: removes a member's profile. Their shared items pass to the admin; their private items are deleted. */
  removeMember(userId: Id): void
  resetDemo(): void
}

const StoreContext = createContext<Store | null>(null)

/** How often an open app checks the server for changes made on other devices. */
const REFRESH_MS = 60_000
const RETRY_MS = 15_000

/**
 * Real logins used to keep one copy per login; now each profile has its own (they see different
 * private items). The admin's profile inherits the old copy, including edits not yet sent.
 */
function adoptOldCopy(accountId: Id, profileId: Id) {
  const old = localStorage.getItem(cacheKey(accountId))
  if (old && !localStorage.getItem(cacheKey(accountId, profileId))) {
    localStorage.setItem(cacheKey(accountId, profileId), old)
    const oldBase = localStorage.getItem(baseKey(accountId))
    if (oldBase) localStorage.setItem(baseKey(accountId, profileId), oldBase)
  }
  localStorage.removeItem(cacheKey(accountId))
  localStorage.removeItem(baseKey(accountId))
}

/** Holds the opened profile's data. Re-mount it (via `key`) when the login or profile changes. */
export function AppStoreProvider({ children }: { children: ReactNode }) {
  const { session, mode } = useAuth()
  const profile = useProfileSession()
  const profileId = profile.profileId
  const accountId = session?.accountId ?? 'signed-out'
  const email = session?.email ?? ''
  const seed = session?.seed ?? 'empty'
  // Real sign-ins keep their data on the server; the demo sign-in keeps it in this browser only.
  const remote = mode === 'supabase' && apiAvailable && !!session
  // Real logins: one copy per profile. Demo: one copy holds every profile (filtered for display).
  const dataKey = remote ? cacheKey(accountId, profileId) : cacheKey(accountId)
  const syncedKey = baseKey(accountId, profileId)
  const [today] = useState(todayISO)
  const [raw, setRawState] = useState<AppData | null>(() => {
    if (remote) {
      if (profile.isAdmin) adoptOldCopy(accountId, profileId)
      const cached = readCache(dataKey)
      return cached && { ...cached, currentUserId: profileId }
    }
    const local = readCache(dataKey) ?? (seed === 'demo' ? createMockData(today) : createEmptyData(email))
    return { ...local, currentUserId: profileId }
  })
  const [syncState, setSyncState] = useState<{ status: SyncStatus; message?: string }>({ status: remote ? 'synced' : 'local' })
  const [loadError, setLoadError] = useState('')

  /** Actions update the data with a function of the current data (or replace it). */
  const setRaw = useCallback((next: AppData | ((s: AppData) => AppData)) => {
    setRawState((s) => (typeof next === 'function' ? (s ? next(s) : s) : next))
  }, [])

  useEffect(() => {
    if (session && raw) keepCopy(dataKey, raw)
  }, [raw, session, dataKey])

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
  const baseRef = useRef<AppData | null>(remote ? readBase(syncedKey) : null)
  const busy = useRef(false)
  // Lets syncNow schedule itself again from a timer.
  const again = useRef<() => Promise<void>>(async () => {})
  const timer = useRef<number | undefined>(undefined)

  const setBase = useCallback(
    (data: AppData) => {
      baseRef.current = data
      keepCopy(syncedKey, data)
    },
    [syncedKey],
  )

  const { lock } = profile
  const failed = useCallback((e: unknown) => {
    // The server no longer accepts this profile (expired, or removed by the admin): pick again.
    if (e instanceof ApiError && e.code === 'profile-required') return lock()
    if (!(e instanceof ApiError)) {
      // A problem in this app after the server answered, not a connection problem: say what it was.
      console.error('Sync failed', e)
      return setSyncState({ status: 'error', message: e instanceof Error ? e.message : String(e) })
    }
    // No connection, server down, or signed-out token: keep the changes and try again later.
    const status = e.status
    if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) setSyncState({ status: 'offline', message: e.message })
    else setSyncState({ status: 'error', message: e.message || 'The server refused the change.' })
  }, [lock])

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
      const server = await fetchData()
      if (rawRef.current !== before) {
        // Edited while we were fetching: send that first, then refresh again.
        setSyncState({ status: 'saving' })
        timer.current = window.setTimeout(() => void again.current(), 500)
        return
      }
      if (before && !baseRef.current) {
        // First sync on this device: bring over anything it holds that the server doesn't.
        const merged = mergeDeviceData(server, before)
        setBase(server)
        replaceData(merged.currentUserId === server.currentUserId ? merged : { ...merged, currentUserId: server.currentUserId })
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
  const isAdmin = profile.isAdmin

  /**
   * A private item belongs to whoever marked it, so its owner and responsible person are them.
   * Only an item's owner may make it private (nobody can hide someone else's bill from them).
   */
  const own = <T extends Ownership>(next: T, existing: T | undefined, me: Id): T => {
    if (!next.isPrivate) return next
    if (existing && !existing.isPrivate && existing.ownerUserId !== me) return { ...next, isPrivate: false }
    return { ...next, ownerUserId: me, responsibleUserId: me }
  }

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
        const bill: Bill = own(
          existing ? { ...existing, ...input } : { ...input, id: billId, createdOn: today, createdByUserId: s.currentUserId },
          existing,
          s.currentUserId,
        )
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
        onBehalfOfUserId: input.onBehalfOfUserId !== input.paidByUserId ? input.onBehalfOfUserId : undefined,
      }
      const occurrences =
        input.actualAmount !== undefined
          ? s.occurrences.map((o) => (o.id === occ.id ? { ...o, amountDue: input.actualAmount!, estimated: false } : o))
          : s.occurrences
      return { ...s, occurrences, payments: [...s.payments, payment] }
    })
  }, [setRaw])

  const updateOccurrence = useCallback((occurrenceId: Id, change: { amountDue?: number; dueDate?: ISODate; minimumDue?: number }) => {
    setRaw((s) => ({
      ...s,
      occurrences: s.occurrences.map((o) =>
        o.id === occurrenceId
          ? { ...o, ...change, minimumDue: 'minimumDue' in change ? change.minimumDue : o.minimumDue, isException: true, estimated: change.amountDue !== undefined ? false : o.estimated }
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
            subscriptions: s.subscriptions.map((x) => (x.id === subId ? own({ ...existing, ...input, priceHistory }, existing, s.currentUserId) : x)),
          }
        }
        const sub: Subscription = own(
          { ...input, id: subId, createdOn: today, createdByUserId: s.currentUserId, priceHistory: [{ effectiveOn: today, price: input.price }] },
          undefined,
          s.currentUserId,
        )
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
    (id: Id, p: { paidOn: ISODate; amount: number; method?: PaymentMethod; receipt?: ReceiptFile; paidByUserId?: Id; onBehalfOfUserId?: Id }) => {
      setRaw((s) => {
        const sub = s.subscriptions.find((x) => x.id === id)
        if (!sub) return s
        const paidBy = p.paidByUserId ?? s.currentUserId
        const payment: Payment = {
          id: newId('p'),
          itemKind: 'subscription',
          itemId: id,
          amount: p.amount,
          paidOn: p.paidOn,
          method: p.method,
          paidByUserId: paidBy,
          recordedAt: stamp(),
          receipt: p.receipt,
          onBehalfOfUserId: p.onBehalfOfUserId !== paidBy ? p.onBehalfOfUserId : undefined,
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
        // Auto-debit SIPs record instalments by themselves from the day they're added (or auto-debit is switched on).
        const fromToday = input.kind === 'sip' && input.autoDebit && (!existing || !existing.autoDebit) ? { recordedThrough: addDays(today, -1) } : {}
        if (existing) return { ...s, savingsGoals: s.savingsGoals.map((g) => (g.id === goalId ? own({ ...existing, ...input, ...fromToday }, existing, s.currentUserId) : g)) }
        const goal: SavingsGoal = own({ ...input, ...fromToday, id: goalId, status: 'active', createdOn: today, createdByUserId: s.currentUserId }, undefined, s.currentUserId)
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
      if (existing) return { ...s, vehicles: s.vehicles.map((v) => (v.id === vehicleId ? own({ ...existing, ...input }, existing, s.currentUserId) : v)) }
      return { ...s, vehicles: [...s.vehicles, own({ ...input, id: vehicleId, createdByUserId: s.currentUserId }, undefined, s.currentUserId)] }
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
    // Restarting a SIP doesn't back-fill the instalments of the days it was paused or stopped.
    setRaw((s) => ({
      ...s,
      savingsGoals: s.savingsGoals.map((g) => (g.id !== id ? g : status === 'active' && g.status !== 'active' ? { ...g, status, recordedThrough: addDays(today, -1) } : { ...g, status })),
    }))
  }, [setRaw, today])

  const deleteSavingsTransaction = useCallback((id: Id) => {
    setRaw((s) => ({ ...s, savingsTransactions: s.savingsTransactions.filter((t) => t.id !== id) }))
  }, [setRaw])

  // Auto-debit SIPs: record each instalment on its debit date. Runs for the SIPs this profile can see,
  // once the data is here (after the first server load for real sign-ins).
  const synced = !remote || syncState.status === 'synced'
  useEffect(() => {
    if (!raw || !synced) return
    const due = raw.savingsGoals
      .filter((g) => !g.isPrivate || g.ownerUserId === profileId)
      .map((g) => ({ g, dates: autoInstalments(g, raw.savingsTransactions, today) }))
      .filter((x) => x.dates.length)
    if (!due.length) return
    setRaw((s) => {
      const add: SavingsTransaction[] = due.flatMap(({ g, dates }) =>
        dates.map((date) => ({ id: autoInstalmentId(g.id, date), goalId: g.id, type: 'contribution' as const, amount: g.plannedMonthly, date, byUserId: g.responsibleUserId, source: 'auto' as const })),
      )
      const ids = new Set(due.map((x) => x.g.id))
      return {
        ...s,
        savingsTransactions: [...s.savingsTransactions.filter((t) => !add.some((a) => a.id === t.id)), ...add],
        savingsGoals: s.savingsGoals.map((g) => (ids.has(g.id) ? { ...g, recordedThrough: today } : g)),
      }
    })
  }, [raw, synced, today, profileId, setRaw])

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

  // Household settings are the admin's (the server ignores anyone else's changes to them).
  const updateSettings = useCallback((patch: Partial<Settings>) => {
    if (!isAdmin) return
    setRaw((s) => ({ ...s, settings: { ...s.settings, ...patch } }))
  }, [setRaw, isAdmin])

  const changeMyPin = useCallback(
    async (currentPin: string, pin: string) => {
      if (remote) return changePinRemote(profileId, currentPin, pin)
      // Demo sign-in: the PIN's hash is part of this browser's copy of the data.
      const me = rawRef.current?.users.find((u) => u.id === profileId)
      if (!me?.pinHash || (await hashPin(accountId, profileId, currentPin)) !== me.pinHash) throw new PinError('wrong-pin', 'Your current PIN is incorrect.')
      const pinHash = await hashPin(accountId, profileId, pin)
      setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === profileId ? { ...u, pinHash, hasPin: true } : u)) }))
    },
    [remote, profileId, accountId, setRaw],
  )

  // Dashboard focus is a personal preference, so it stays on this device, per profile.
  const scopeKey = `life-maintenance:scope:${accountId}:${profileId}`
  const [dashboardScope, setScopeState] = useState<DashboardScope>(() => (localStorage.getItem(scopeKey) as DashboardScope | null) ?? 'all')
  const setDashboardScope = useCallback(
    (scope: DashboardScope) => {
      localStorage.setItem(scopeKey, scope)
      setScopeState(scope)
    },
    [scopeKey],
  )

  const renameHousehold = useCallback((name: string) => {
    if (!isAdmin) return
    setRaw((s) => (s.household ? { ...s, household: { ...s.household, name } } : s))
  }, [setRaw, isAdmin])

  const patchOwnership = useCallback((kind: ResponsibleKind, id: Id, patch: Partial<Ownership>) => {
    setRaw((s) => {
      // Private items stay with their owner.
      const fix = <T extends Ownership & { id: Id }>(list: T[]) => list.map((r) => (r.id === id && !r.isPrivate ? { ...r, ...patch } : r))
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
    if (!isAdmin) return
    setRaw((s) => {
      if (!s.household || userId === s.currentUserId) return s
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
  }, [setRaw, isAdmin])

  const updateProfile = useCallback((input: { profile: Partial<Pick<User, 'relationship' | 'email' | 'upiId'>> & Pick<User, 'name' | 'avatar' | 'color' | 'salary'>; currency: CurrencyCode }) => {
    setRaw((s) => ({
      ...s,
      users: s.users.map((u) => (u.id === s.currentUserId ? { ...u, ...input.profile } : u)),
      settings:
        !isAdmin || input.currency === s.settings.currency
          ? s.settings
          : { ...s.settings, currency: input.currency, timezone: timezoneForCurrency(input.currency) },
    }))
  }, [setRaw, isAdmin])

  const updateReminderPrefs = useCallback((patch: Partial<Pick<User, 'reminderTime' | 'hideNotificationAmounts' | 'emailDigest'>>) => {
    setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === s.currentUserId ? { ...u, ...patch } : u)) }))
  }, [setRaw])

  const setAppearance = useCallback((appearance: ProfileAppearance) => {
    setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === s.currentUserId ? { ...u, appearance } : u)) }))
  }, [setRaw])

  const markTourSeen = useCallback(() => {
    setRaw((s) => ({ ...s, users: s.users.map((u) => (u.id === s.currentUserId && !u.tourSeenAt ? { ...u, tourSeenAt: stamp() } : u)) }))
  }, [setRaw])

  const setPaymentReceipt = useCallback((paymentId: Id, receipt: ReceiptFile | null) => {
    setRaw((s) => ({ ...s, payments: s.payments.map((p) => (p.id === paymentId ? { ...p, receipt: receipt ?? undefined } : p)) }))
  }, [setRaw])

  // ---- UPI payments

  const importUpiTransactions = useCallback((fileName: string, rows: UpiImportRow[]) => {
    if (!rows.length) return 0
    const batchId = newId('ub')
    setRaw((s) => {
      const now = stamp()
      const txs: UpiTransaction[] = []
      const entries: SettleEntry[] = []
      for (const { forUserId, ...r } of rows) {
        const tx: UpiTransaction = { ...r, id: newId('ut'), importBatchId: batchId, createdAt: now }
        txs.push(tx)
        if (forUserId && forUserId !== tx.paidByUserId && canSetUpiFor(tx)) entries.push(upiSettleEntry(tx, forUserId, s.currentUserId, now))
      }
      return {
        ...s,
        upiImports: [...s.upiImports, { id: batchId, fileName, importedAt: now, importedByUserId: s.currentUserId, rowCount: rows.length }],
        upiTransactions: [...s.upiTransactions, ...txs],
        settleEntries: entries.length ? [...s.settleEntries, ...entries] : s.settleEntries,
      }
    })
    return rows.length
  }, [setRaw])

  const addUpiTransaction = useCallback((input: UpiTransactionInput) => {
    setRaw((s) => ({ ...s, upiTransactions: [...s.upiTransactions, { ...input, id: newId('ut'), createdAt: stamp() }] }))
  }, [setRaw])

  const updateUpiTransactions = useCallback((ids: Id[], patch: { category?: UpiCategory; reviewStatus?: ReviewStatus; note?: string; isPrivate?: boolean }) => {
    const set = new Set(ids)
    setRaw((s) => ({
      ...s,
      upiTransactions: s.upiTransactions.map((t) => {
        if (!set.has(t.id)) return t
        const next = { ...t, ...patch }
        if (patch.isPrivate !== undefined && t.paidByUserId !== s.currentUserId) next.isPrivate = t.isPrivate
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
    // A Settle up entry made from a deleted UPI payment goes with it.
    setRaw((s) => ({
      ...s,
      upiTransactions: s.upiTransactions.filter((t) => !set.has(t.id)),
      settleEntries: s.settleEntries.filter((e) => !e.upiTransactionId || !set.has(e.upiTransactionId)),
    }))
  }, [setRaw])

  const setUpiFor = useCallback((ids: Id[], forUserId: Id) => {
    const current = rawRef.current
    if (!current) return 0
    const preview = applyUpiFor(current, ids, forUserId, stamp())
    if (!preview.changed) return 0
    if (remote) for (const e of preview.removed) if (e.receipt) void deleteReceipt(e.receipt).catch(() => undefined)
    const now = stamp()
    setRaw((s) => ({ ...s, settleEntries: applyUpiFor(s, ids, forUserId, now).entries }))
    return preview.changed
  }, [setRaw, remote])

  const recordUpiRepayment = useCallback((txId: Id, fromUserId: Id) => {
    setRaw((s) => {
      const t = s.upiTransactions.find((x) => x.id === txId)
      if (!t || t.direction !== 'credit' || fromUserId === t.paidByUserId || s.settleEntries.some((e) => e.upiTransactionId === txId)) return s
      const entry: SettleEntry = {
        id: newId('se'),
        kind: 'settlement',
        amount: t.amount,
        date: t.date,
        paidByUserId: fromUserId,
        forUserId: t.paidByUserId,
        method: 'upi',
        note: t.upiReference ? `UPI ref ${t.upiReference}` : undefined,
        createdByUserId: s.currentUserId,
        createdAt: stamp(),
        upiTransactionId: t.id,
      }
      return { ...s, settleEntries: [...s.settleEntries, entry] }
    })
  }, [setRaw])

  const linkUpiPayment = useCallback((txId: Id, target: { kind: 'bill'; occurrenceId: Id } | { kind: 'subscription'; subscriptionId: Id }) => {
    setRaw((s) => {
      const tx = s.upiTransactions.find((t) => t.id === txId)
      if (!tx || tx.linkedPaymentId) return s
      const base = {
        id: newId('p'),
        amount: tx.amount,
        paidOn: tx.date,
        method: 'upi' as const,
        paidByUserId: tx.paidByUserId,
        note: tx.upiReference ? `UPI ref ${tx.upiReference}` : `UPI · ${tx.merchantRaw}`.slice(0, 200),
        recordedAt: stamp(),
      }
      let payment: Payment
      let subscriptions = s.subscriptions
      if (target.kind === 'bill') {
        const occ = s.occurrences.find((o) => o.id === target.occurrenceId)
        if (!occ) return s
        // Settle up: paying a bill someone else is responsible for means they owe the payer.
        payment = { ...base, itemKind: 'bill', itemId: occ.billId, occurrenceId: occ.id, onBehalfOfUserId: owerFor(s.bills.find((b) => b.id === occ.billId), tx.paidByUserId) }
      } else {
        const sub = s.subscriptions.find((x) => x.id === target.subscriptionId)
        if (!sub) return s
        payment = { ...base, itemKind: 'subscription', itemId: sub.id, onBehalfOfUserId: owerFor(sub, tx.paidByUserId) }
        subscriptions = s.subscriptions.map((x) =>
          x.id === sub.id ? { ...x, nextRenewalDate: nextRenewal(x.nextRenewalDate, x.billingCycle), trialEndsOn: undefined } : x,
        )
      }
      return {
        ...s,
        subscriptions,
        payments: [...s.payments, payment],
        // The money already counts as a bill/subscription payment, so it's sorted under Bills and confirmed.
        upiTransactions: s.upiTransactions.map((t) =>
          t.id === txId
            ? { ...t, linkedPaymentId: payment.id, category: t.category === 'uncategorized' ? 'bills' : t.category, categorySource: t.category === 'uncategorized' ? 'manual' : t.categorySource, reviewStatus: t.reviewStatus === 'needs-review' ? 'confirmed' : t.reviewStatus }
            : t,
        ),
      }
    })
  }, [setRaw])

  const dismissUpiMatches = useCallback((ids: Id[]) => {
    const set = new Set(ids)
    setRaw((s) => ({ ...s, upiTransactions: s.upiTransactions.map((t) => (set.has(t.id) ? { ...t, matchDismissed: true } : t)) }))
  }, [setRaw])

  const saveBudgets = useCallback((entries: { category?: UpiCategory; monthlyLimit: number }[]) => {
    setRaw((s) => {
      let budgets = [...s.budgets]
      for (const e of entries) {
        const existing = budgets.find((b) => (b.category ?? null) === (e.category ?? null))
        if (e.monthlyLimit <= 0) budgets = budgets.filter((b) => b !== existing)
        else if (existing) {
          if (existing.monthlyLimit !== e.monthlyLimit) budgets = budgets.map((b) => (b === existing ? { ...b, monthlyLimit: e.monthlyLimit, updatedAt: stamp() } : b))
        } else budgets.push({ id: newId('bg'), category: e.category, monthlyLimit: e.monthlyLimit, createdByUserId: s.currentUserId, updatedAt: stamp() })
      }
      return { ...s, budgets }
    })
  }, [setRaw])

  const saveDocument = useCallback(
    (input: DocumentInput, id?: Id) => {
      const docId = id ?? newId('doc')
      // A replaced file is removed from storage (outside the state update, which may run twice).
      const before = rawRef.current?.documents.find((d) => d.id === docId)?.file
      if (remote && before && before.path !== input.file?.path) void deleteReceipt(before).catch(() => undefined)
      setRaw((s) => {
        const existing = s.documents.find((d) => d.id === docId)
        let doc: HouseholdDocument = existing ? { ...existing, ...input } : { ...input, id: docId, createdOn: today }
        // Only the owner can make a document private (and then it's theirs alone).
        if (doc.isPrivate && existing && !existing.isPrivate && existing.ownerUserId !== s.currentUserId) doc = { ...doc, isPrivate: false }
        else if (doc.isPrivate) doc = { ...doc, ownerUserId: s.currentUserId }
        return { ...s, documents: existing ? s.documents.map((d) => (d.id === docId ? doc : d)) : [...s.documents, doc] }
      })
      return docId
    },
    [setRaw, today, remote],
  )

  const deleteDocument = useCallback((id: Id) => {
    const file = rawRef.current?.documents.find((d) => d.id === id)?.file
    if (remote && file) void deleteReceipt(file).catch(() => undefined)
    setRaw((s) => ({ ...s, documents: s.documents.filter((d) => d.id !== id) }))
  }, [setRaw, remote])

  // ---- Income

  const saveIncome = useCallback(
    (input: IncomeInput, id?: Id) => {
      const incomeId = id ?? newId('inc')
      setRaw((s) => {
        const existing = s.incomes.find((i) => i.id === incomeId)
        let income: Income = existing ? { ...existing, ...input } : { ...input, id: incomeId, ownerUserId: s.currentUserId, createdOn: today }
        // Only the owner can make an entry private (and then it's theirs alone).
        if (income.isPrivate && existing && !existing.isPrivate && existing.ownerUserId !== s.currentUserId) income = { ...income, isPrivate: false }
        return { ...s, incomes: existing ? s.incomes.map((i) => (i.id === incomeId ? income : i)) : [...s.incomes, income] }
      })
      return incomeId
    },
    [setRaw, today],
  )

  const deleteIncome = useCallback((id: Id) => setRaw((s) => ({ ...s, incomes: s.incomes.filter((i) => i.id !== id) })), [setRaw])

  // ---- Settle up

  const saveSettleEntry = useCallback(
    (input: SettleEntryInput, id?: Id) => {
      const entryId = id ?? newId('se')
      setRaw((s) => {
        const existing = s.settleEntries.find((e) => e.id === entryId)
        // Editing answers a query: the line counts again with the corrected details.
        const entry: SettleEntry = existing
          ? { ...existing, ...input, query: undefined }
          : { ...input, id: entryId, createdByUserId: s.currentUserId, createdAt: stamp() }
        return { ...s, settleEntries: existing ? s.settleEntries.map((e) => (e.id === entryId ? entry : e)) : [...s.settleEntries, entry] }
      })
      return entryId
    },
    [setRaw],
  )

  const deleteSettleEntry = useCallback((id: Id) => {
    const file = rawRef.current?.settleEntries.find((e) => e.id === id)?.receipt
    if (remote && file) void deleteReceipt(file).catch(() => undefined)
    setRaw((s) => ({ ...s, settleEntries: s.settleEntries.filter((e) => e.id !== id) }))
  }, [setRaw, remote])

  const setOwingQuery = useCallback(
    (key: OwingKey, reason: string | null) => {
      const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
      setRaw((s) => {
        const query = reason === null ? undefined : { byUserId: s.currentUserId, reason, at: stamp() }
        if (kind === 'se') return { ...s, settleEntries: s.settleEntries.map((e) => (e.id === id ? { ...e, query } : e)) }
        return { ...s, payments: s.payments.map((p) => (p.id === id ? { ...p, owingQuery: query } : p)) }
      })
    },
    [setRaw],
  )
  const queryOwing = useCallback((key: OwingKey, reason: string) => setOwingQuery(key, reason), [setOwingQuery])
  const clearOwingQuery = useCallback((key: OwingKey) => setOwingQuery(key, null), [setOwingQuery])

  const setPaymentOnBehalf = useCallback((paymentId: Id, userId: Id | undefined) => {
    setRaw((s) => ({
      ...s,
      payments: s.payments.map((p) =>
        p.id === paymentId ? { ...p, onBehalfOfUserId: userId && userId !== p.paidByUserId ? userId : undefined, owingQuery: undefined } : p,
      ),
    }))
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

  // What this profile may see. (Real logins only receive that much from the server anyway.)
  const visible = useMemo(() => (raw ? visibleTo(raw, profileId) : null), [raw, profileId])

  // The opened profile was removed (by the admin, on another device, or by resetting the demo).
  const missing = !!raw && raw.account.configured && !raw.users.some((u) => u.id === profileId)
  useEffect(() => {
    if (missing) lock()
  }, [missing, lock])

  if (!raw || !visible || missing) return <LoadingData error={loadError} onRetry={() => void syncNow()} />
  const data = visible

  const value: Store = {
    today,
    sync: { ...syncState, retry: () => void syncNow() },
    raw: data,
    data,
    isAdmin,
    switchProfile: lock,
    dashboardScope,
    setDashboardScope,
    changeMyPin,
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
    linkUpiPayment,
    dismissUpiMatches,
    saveBudgets,
    saveDocument,
    deleteDocument,
    saveIncome,
    deleteIncome,
    saveSettleEntry,
    deleteSettleEntry,
    queryOwing,
    clearOwingQuery,
    setPaymentOnBehalf,
    setUpiFor,
    recordUpiRepayment,
    rememberMerchant,
    updateMerchantMapping,
    deleteMerchantMapping,
    addSavingsTransaction,
    deleteSavingsTransaction,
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
    updateProfile,
    setAppearance,
    updateReminderPrefs,
    markTourSeen,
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
