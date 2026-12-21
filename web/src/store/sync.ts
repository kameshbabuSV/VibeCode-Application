import { DATA_VERSION } from '../data/mock'
import { apiFetch } from '../lib/api'
import type { Account, AppData, Household, Id, ReminderResolution } from '../types'
import { pickCurrentUser, type ChangeSet } from './syncDiff'

// Sync with the API. The app keeps working on its own copy of the data (fast, and usable
// offline) and sends what changed: every save compares the data with the last copy the server
// confirmed ("base") and sends the difference. Ids are the app's own, so a batch sent twice
// (a retry after a dropped connection) does no harm.

/** What GET /api/data returns. */
interface Snapshot extends Omit<AppData, 'version' | 'currentUserId' | 'account' | 'household' | 'reminderResolutions'> {
  account: Account
  household?: Household
  reminderResolutions: { id: string; resolution: ReminderResolution }[]
}

export async function fetchData(preferredUser?: Id): Promise<AppData> {
  const res = await apiFetch('/api/data')
  const s = (await res.json()) as Snapshot
  const household = s.household ?? null
  return {
    version: DATA_VERSION,
    account: s.account,
    currentUserId: pickCurrentUser(s.users, household, preferredUser),
    users: s.users,
    household,
    bills: s.bills,
    occurrences: s.occurrences,
    subscriptions: s.subscriptions,
    payments: s.payments,
    vehicles: s.vehicles,
    fuelLogs: s.fuelLogs,
    maintenance: s.maintenance,
    vehicleDocuments: s.vehicleDocuments,
    savingsGoals: s.savingsGoals,
    savingsTransactions: s.savingsTransactions,
    customReminders: s.customReminders,
    reminderResolutions: Object.fromEntries(s.reminderResolutions.map((r) => [r.id, r.resolution])),
    settings: s.settings,
    upiTransactions: s.upiTransactions,
    merchantMappings: s.merchantMappings,
    upiImports: s.upiImports,
  }
}

export async function pushChanges(changes: ChangeSet): Promise<void> {
  await apiFetch('/api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) })
}

