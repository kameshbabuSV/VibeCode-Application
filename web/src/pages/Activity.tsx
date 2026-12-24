import { History, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Avatar, Button, Card, EmptyState, PageHeader, PersonName } from '../components/ui'
import { apiFetch } from '../lib/api'
import { formatDateLong, relativeDay } from '../lib/dates'
import { money } from '../lib/format'
import { useStore } from '../store/AppStore'
import { useProfileSession } from '../store/ProfileGate'
import type { ActivityEntry } from '../types'

/** What kind of thing each synced collection holds, for sentences like "added the bill House rent". */
const noun: Record<string, string> = {
  users: 'profile',
  bills: 'bill',
  subscriptions: 'subscription',
  payments: '',
  vehicles: 'vehicle',
  fuelLogs: 'a fuel fill for',
  maintenance: 'service record',
  vehicleDocuments: 'vehicle document',
  savingsGoals: 'savings goal',
  savingsTransactions: '',
  customReminders: 'reminder',
  incomes: 'income',
  upiImports: 'UPI statement',
  budgets: 'budget for',
  documents: 'document',
}

function sentence(e: ActivityEntry): string {
  const amount = e.amount !== undefined && e.amount !== null ? money(Math.abs(e.amount)) : ''
  switch (e.collection) {
    case 'payments':
      return e.action === 'paid' ? `paid ${amount} for ${e.label}` : `${e.action} ${e.label}`
    case 'savingsTransactions':
      if (e.action === 'added') return (e.amount ?? 0) < 0 ? `withdrew ${amount} from ${e.label}` : `saved ${amount} towards ${e.label}`
      return `${e.action} a savings entry for ${e.label}`
    case 'fuelLogs':
      return e.action === 'added' ? `logged fuel for ${e.label}${amount ? ` (${amount})` : ''}` : `${e.action} a fuel entry for ${e.label}`
    case 'upiImports':
      return `imported ${e.label} (${e.amount ?? 0} payments)`
    case 'budgets':
      return e.action === 'deleted' ? `removed the ${e.label} budget` : `set the ${e.label} budget to ${amount} a month`
    case 'settleEntries':
      return e.action === 'added' ? `recorded ${e.label.startsWith('settle-up') ? 'a ' : ''}${e.label} (${amount})` : `${e.action} ${e.label.startsWith('settle-up') ? 'a ' : ''}${e.label}`
    case 'users':
      return e.action === 'joined' ? 'joined the household' : `${e.action} the profile ${e.label}`
    case '':
      return `synced ${e.amount ?? 'many'} changes from a device`
    default: {
      const n = noun[e.collection] ?? 'item'
      return `${e.action} ${n ? `the ${n} ` : ''}${e.label}${amount && e.collection === 'maintenance' ? ` (${amount})` : ''}`.replace('the a ', 'a ')
    }
  }
}

export function Activity() {
  const { remote } = useProfileSession()
  const { data, today } = useStore()
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null)
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(100)

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await apiFetch(`/api/activity?limit=${limit}`)
      setEntries((await res.json()) as ActivityEntry[])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the history.')
    }
  }, [limit])

  useEffect(() => {
    // Loading from the server is the external system this effect syncs with.
    // eslint-disable-next-line react/set-state-in-effect
    if (remote) void load()
  }, [remote, load])

  const known = new Set(data.users.map((u) => u.id))
  const groups = new Map<string, ActivityEntry[]>()
  for (const e of entries ?? []) {
    const day = e.at.slice(0, 10)
    groups.set(day, [...(groups.get(day) ?? []), e])
  }

  return (
    <>
      <PageHeader
        title="Activity"
        description="Who added, paid or changed what — so nobody has to ask “did you pay the rent?”"
        actions={
          remote ? (
            <Button variant="secondary" icon={RefreshCw} onClick={() => void load()}>
              Refresh
            </Button>
          ) : undefined
        }
      />
      <Card>
        {!remote ? (
          <EmptyState icon={History} title="History is kept on the server">
            The demo login keeps everything in this browser, so there’s no shared history. Sign in with your own account to see who did what.
          </EmptyState>
        ) : error ? (
          <EmptyState icon={History} title="Couldn’t load the history">
            {error}
          </EmptyState>
        ) : entries === null ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">Loading…</p>
        ) : entries.length === 0 ? (
          <EmptyState icon={History} title="Nothing yet">
            Changes appear here once they’re saved to the server.
          </EmptyState>
        ) : (
          <>
            {[...groups.entries()].map(([day, list]) => (
              <div key={day}>
                <div className="border-y border-slate-100 bg-slate-50 px-5 py-1.5 text-xs font-medium text-slate-500 first:border-t-0">
                  {relativeDay(day, today)} · {formatDateLong(day)}
                </div>
                <ul className="divide-y divide-slate-100">
                  {list.map((e) => (
                    <li key={e.id} className="flex items-start gap-3 px-5 py-2.5 text-sm">
                      <Avatar userId={known.has(e.profileId) ? e.profileId : undefined} size="sm" />
                      <p className="min-w-0 flex-1 text-slate-700">
                        <span className="font-medium text-slate-900">{known.has(e.profileId) ? <PersonName userId={e.profileId} /> : 'A removed profile'}</span> {sentence(e)}
                      </p>
                      <time className="shrink-0 text-xs text-slate-400" dateTime={e.at}>
                        {new Date(e.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                      </time>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {entries.length >= limit && limit < 500 && (
              <button type="button" onClick={() => setLimit(500)} className="w-full border-t border-slate-100 px-5 py-2.5 text-sm font-medium text-brand-600 hover:bg-slate-50">
                Show older
              </button>
            )}
          </>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Private items show up only for their owner.</p>
    </>
  )
}
