import { ArrowRightLeft, CheckCircle2, Clock, ExternalLink, Eye, House, Lock, Pencil, Trash2, UserCheck, UserPlus, Users } from 'lucide-react'
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AddMemberModal } from '../components/forms'
import { RowMenu } from '../components/RowMenu'
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  Chips,
  EmptyState,
  Field,
  Input,
  Modal,
  ModuleBadge,
  PageHeader,
  Person,
  ProgressBar,
  StatCard,
  StatusBadge,
  cx,
  useConfirm,
} from '../components/ui'
import { addDays, formatDate, relativeDay, sameMonth } from '../lib/dates'
import { money } from '../lib/format'
import { allOccurrenceViews, goalProgress, monthlyCommitments, nextDueFor, type ModuleKey } from '../lib/selectors'
import { monthlyEquivalent as goalMonthly, nextInstalment } from '../lib/sip'
import { useStore, type ResponsibleKind } from '../store/AppStore'
import { roleOf } from '../store/profiles'
import { useItemActions } from '../components/ItemMenu'
import type { ContributionModel, Id } from '../types'

// How the household divides costs. Only "assigned" is used today; how to split
// fairly when partners earn differently is still to be decided.
const modelCopy: Record<ContributionModel, { label: string; detail: string }> = {
  assigned: { label: 'Assigned responsibility', detail: 'Each item has one person responsible — e.g. you pay rent, your partner pays electricity.' },
  equal: { label: 'Equal split', detail: 'Costs are split evenly, such as 50:50.' },
  percentage: { label: 'Percentage split', detail: 'Split by agreed percentages, such as 60:40.' },
  fixed: { label: 'Fixed contributions', detail: 'Each member contributes a fixed amount, such as ₹10,000 and ₹5,000.' },
}

const itemKind = { bills: 'bill', subscriptions: 'subscription', vehicles: 'vehicle', savings: 'goal' } as const

const moduleKind: Record<Exclude<ModuleKey, 'reminders' | 'documents'>, ResponsibleKind> = {
  bills: 'bills',
  subscriptions: 'subscriptions',
  vehicles: 'vehicles',
  savings: 'savingsGoals',
}

interface ResponsibilityRow {
  id: string
  module: Exclude<ModuleKey, 'reminders' | 'documents'>
  title: string
  href: string
  amount?: number
  amountLabel?: string
  responsibleUserId: Id
  ownerUserId: Id
  /** Private items stay with their owner: no handing over, no one else responsible. */
  isPrivate?: boolean
  next?: string
  status: ReactNode
}

/** The next planned contribution date of a savings goal: this month's, unless it's already been made. */
function RenameModal({ open, current, onClose, onSave }: { open: boolean; current: string; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(current)
  const [error, setError] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Give your household a name.')
    onSave(name.trim())
    onClose()
  }
  return (
    <Modal open={open} onClose={onClose} title="Rename household">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Household name" hint="Shown on the dashboard and this page.">
          <Input value={name} onChange={(e) => (setName(e.target.value), setError(''))} autoFocus maxLength={60} />
        </Field>
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={name.trim() === current}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function Household() {
  const { data, raw, today, removeMember, renameHousehold, setResponsible, setOwner, isAdmin } = useStore()
  const itemActions = useItemActions()
  const [member, setMember] = useState<string>('all')
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [picking, setPicking] = useState<{ kind: 'responsible' | 'owner'; row: ResponsibilityRow } | null>(null)
  const [confirm, confirmDialog] = useConfirm()
  const navigate = useNavigate()
  const hh = data.household
  const isMember = hh?.members.some((m) => m.userId === data.currentUserId && m.status === 'active')

  const views = useMemo(() => allOccurrenceViews(data, today), [data, today])

  if (!hh || !isMember)
    return (
      <>
        <PageHeader title="Household" />
        <Card>
          <EmptyState icon={House} title="It’s just you so far">
            Add a profile for your partner or family member to split who pays what.
            <div className="mt-4">
              <Button icon={UserPlus} onClick={() => setAdding(true)}>
                Add member
              </Button>
            </div>
          </EmptyState>
        </Card>
        <AddMemberModal open={adding} onClose={() => setAdding(false)} />
      </>
    )

  // The admin (the login's first profile) manages people and the household's name.
  const admin = raw.users.find((u) => roleOf(u, raw) === 'admin')
  const firstName = (id: Id) => raw.users.find((u) => u.id === id)?.name.split(' ')[0] ?? 'them'

  // Everything on the login belongs to the household.
  const activeBills = data.bills.filter((b) => b.status !== 'archived')
  const activeSubs = data.subscriptions.filter((s) => s.status === 'active')
  const vehicles = data.vehicles
  const activeGoals = data.savingsGoals.filter((g) => g.status === 'active')

  const rows: ResponsibilityRow[] = [
    ...activeBills.map((b): ResponsibilityRow => {
      const n = nextDueFor(b.id, views)
      return {
        id: b.id,
        module: 'bills',
        title: b.name,
        href: `/bills/${b.id}`,
        amount: n ? n.occurrence.amountDue : b.amount,
        responsibleUserId: b.responsibleUserId,
        ownerUserId: b.ownerUserId,
        isPrivate: b.isPrivate,
        next: n?.occurrence.dueDate,
        status: n ? <StatusBadge status={n.status} partial={n.isPartial} /> : <Badge>{b.status === 'paused' ? 'Paused' : 'No upcoming'}</Badge>,
      }
    }),
    ...activeSubs.map(
      (s): ResponsibilityRow => ({
        id: s.id,
        module: 'subscriptions',
        title: s.name,
        href: `/subscriptions/${s.id}`,
        amount: s.price,
        responsibleUserId: s.responsibleUserId,
        ownerUserId: s.ownerUserId,
        isPrivate: s.isPrivate,
        next: s.nextRenewalDate,
        status: s.nextRenewalDate < today ? <Badge tone="rose">Overdue</Badge> : <Badge tone="violet">Renews</Badge>,
      }),
    ),
    ...vehicles.map((v): ResponsibilityRow => {
      const doc = data.vehicleDocuments.filter((d) => d.vehicleId === v.id).sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))[0]
      return {
        id: v.id,
        module: 'vehicles',
        title: `${v.name} — upkeep & documents`,
        href: `/vehicles?v=${v.id}`,
        responsibleUserId: v.responsibleUserId,
        ownerUserId: v.ownerUserId,
        isPrivate: v.isPrivate,
        next: doc?.expiresOn,
        status: doc && doc.expiresOn <= addDays(today, 30) ? <Badge tone="amber">Renewal soon</Badge> : <Badge tone="emerald">Up to date</Badge>,
      }
    }),
    ...activeGoals.map((g): ResponsibilityRow => {
      const p = goalProgress(g, data.savingsTransactions, today)
      return {
        id: g.id,
        module: 'savings',
        title: g.name,
        href: `/savings?g=${g.id}`,
        amount: Math.round(goalMonthly(g)),
        amountLabel: '/ month',
        responsibleUserId: g.responsibleUserId,
        ownerUserId: g.ownerUserId,
        isPrivate: g.isPrivate,
        next: nextInstalment(g, data.savingsTransactions, today),
        status:
          g.targetAmount > 0 ? (
            <Badge tone="emerald">{Math.round(p.percent)}% saved</Badge>
          ) : (
            <Badge tone="blue">SIP · {money(p.saved)} invested</Badge>
          ),
      }
    }),
  ].sort((a, b) => (a.next ?? '9999').localeCompare(b.next ?? '9999'))

  const filtered = member === 'all' ? rows : rows.filter((r) => r.responsibleUserId === member)

  // ---- Monthly commitments: the same figure as the dashboard's "Whole household" view.
  const commitments = monthlyCommitments(data, today)

  // ---- This month: bill due dates + subscription renewals.
  const billsThisMonth = views.filter((v) => v.bill.status !== 'archived' && sameMonth(v.occurrence.dueDate, today))
  const subsPending = activeSubs.filter((s) => sameMonth(s.nextRenewalDate, today) || s.nextRenewalDate < today)
  const subPaymentsThisMonth = data.payments.filter((p) => p.itemKind === 'subscription' && sameMonth(p.paidOn, today))
  const pendingCount = billsThisMonth.filter((v) => v.status !== 'paid').length + subsPending.length
  const pendingAmount = billsThisMonth.filter((v) => v.status !== 'paid').reduce((s, v) => s + v.remaining, 0) + subsPending.reduce((s, x) => s + x.price, 0)
  const pendingOverdue = billsThisMonth.some((v) => v.status === 'overdue') || subsPending.some((s) => s.nextRenewalDate < today)
  const doneBills = billsThisMonth.filter((v) => v.status === 'paid')
  const doneCount = doneBills.length + subPaymentsThisMonth.length
  const doneAmount = doneBills.reduce((s, v) => s + v.occurrence.amountDue, 0) + subPaymentsThisMonth.reduce((s, p) => s + p.amount, 0)

  // ---- Contributions this month: bills, subscriptions, savings and vehicle costs.
  // Fuel and service entries count for whoever paid; older entries without a payer count for the vehicle's responsible person.
  const active = hh.members.filter((m) => m.status === 'active')
  const vehicleOf = new Map(data.vehicles.map((v) => [v.id, v]))
  const contributions = active.map((m) => {
    const user = raw.users.find((u) => u.id === m.userId)
    const paid = data.payments.filter((p) => p.paidByUserId === m.userId && sameMonth(p.paidOn, today)).reduce((s, p) => s + p.amount, 0)
    const saved = data.savingsTransactions
      .filter((t) => t.byUserId === m.userId && t.type === 'contribution' && sameMonth(t.date, today))
      .reduce((s, t) => s + t.amount, 0)
    const payer = (e: { vehicleId: Id; paidByUserId?: Id }) => e.paidByUserId ?? vehicleOf.get(e.vehicleId)?.responsibleUserId
    const vehicle =
      data.fuelLogs.filter((f) => sameMonth(f.date, today) && payer(f) === m.userId).reduce((s, f) => s + f.totalCost, 0) +
      data.maintenance.filter((x) => sameMonth(x.date, today) && payer(x) === m.userId).reduce((s, x) => s + x.cost, 0)
    const total = paid + saved + vehicle
    return { userId: m.userId, paid, saved, vehicle, total, salary: user?.salary }
  })
  const totalContrib = contributions.reduce((s, c) => s + c.total, 0)

  /** Active members other than `id`. */
  const others = (id: Id) => active.map((m) => m.userId).filter((u) => u !== id)

  const transferConfirm = (r: ResponsibilityRow, to: Id) =>
    confirm({
      title: `Transfer ${r.title} to ${firstName(to)}?`,
      confirmLabel: 'Transfer ownership',
      cancelLabel: 'Cancel',
      tone: 'primary',
      onConfirm: () => setOwner(moduleKind[r.module], r.id, to),
      message: `${firstName(to)} becomes the owner and will be the only one who can delete or transfer it. Who is responsible for paying doesn’t change.`,
    })

  const removeConfirm = (userId: Id) =>
    confirm({
      title: `Remove ${firstName(userId)} from ${hh.name}?`,
      confirmLabel: 'Remove member',
      onConfirm: () => removeMember(userId),
      message: (
        <div className="space-y-2">
          <p>{firstName(userId)}'s profile will be removed from this login.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Shared items they own or were responsible for pass to you.</li>
            <li>Shared bills, payments and history are kept.</li>
            <li>Anything they marked private is deleted — nobody else may see it.</li>
          </ul>
        </div>
      ),
    })

  return (
    <>
      <PageHeader
        title={hh.name}
        description="Who handles what across your household. Everyone sees shared items; private items only their owner."
        badge={
          <Button
            size="sm"
            variant="ghost"
            icon={Pencil}
            aria-label="Rename household"
            title={isAdmin ? 'Rename household' : `Only ${admin ? firstName(admin.id) : 'the admin'} (admin) can rename the household`}
            disabled={!isAdmin}
            onClick={() => setRenaming(true)}
          />
        }
        actions={
          <Button icon={UserPlus} onClick={() => setAdding(true)}>
            Add member
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          label="Monthly commitments"
          value={money(Math.round(commitments.total))}
          hint={`Bills ${money(Math.round(commitments.bills))} · Subs ${money(Math.round(commitments.subscriptions))} · Savings ${money(Math.round(commitments.savings))} · Vehicles ${money(Math.round(commitments.vehicles))}`}
          icon={Users}
          tone="brand"
        />
        <StatCard label="Pending this month" value={pendingCount} hint={`${money(pendingAmount)} · bills & renewals`} icon={Clock} tone={pendingOverdue ? 'danger' : 'default'} />
        <StatCard label="Completed this month" value={doneCount} hint={`${money(doneAmount)} · bills & renewals`} icon={CheckCircle2} tone="success" />
        <StatCard label="Members" value={active.length} hint="Profiles on this login" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Responsibilities"
            subtitle="Who is responsible, what's due and whether it's done"
            action={
              <Chips
                value={member}
                onChange={setMember}
                options={[{ value: 'all', label: 'Everyone' }, ...active.map((m) => ({ value: m.userId, label: m.userId === data.currentUserId ? 'Me' : firstName(m.userId) }))]}
              />
            }
          />
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-2.5">Item</th>
                  <th className="px-5 py-2.5 text-right">Amount</th>
                  <th className="px-5 py-2.5">Next</th>
                  <th className="px-5 py-2.5">Responsible</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="w-10 px-3 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <Link to={r.href} className="font-medium text-slate-900 hover:text-brand-700">
                        {r.title}
                      </Link>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <ModuleBadge module={r.module} />
                        {r.isPrivate && (
                          <Badge tone="violet" icon={Lock}>
                            Private
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="tabular whitespace-nowrap px-5 py-3 text-right font-semibold text-slate-900">
                      {r.amount !== undefined ? money(r.amount) : '—'}
                      {r.amountLabel && <span className="text-xs font-normal text-slate-500"> {r.amountLabel}</span>}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3">
                      {r.next ? (
                        <>
                          <div className="text-slate-800">{formatDate(r.next)}</div>
                          <div className="text-xs text-slate-500">{relativeDay(r.next, today)}</div>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <Person userId={r.responsibleUserId} />
                    </td>
                    <td className="px-5 py-3">{r.status}</td>
                    <td className="px-3 py-3 text-right">
                      <RowMenu
                        items={[
                          ...itemActions.items({ kind: itemKind[r.module], id: r.id }, { open: false, editOnly: true }),
                          { label: 'Open', icon: ExternalLink, onClick: () => navigate(r.href) },
                          // Anyone can change who pays; it takes effect straight away.
                          // With two people it's one click; with more, a picker keeps the menu short.
                          active.length < 2 || r.isPrivate
                            ? null
                            : others(r.responsibleUserId).length === 1
                            ? {
                                label: others(r.responsibleUserId)[0] === data.currentUserId ? 'I’ll be responsible' : `Make ${firstName(others(r.responsibleUserId)[0])} responsible`,
                                icon: UserCheck,
                                separated: true,
                                onClick: () => setResponsible(moduleKind[r.module], r.id, others(r.responsibleUserId)[0]),
                              }
                            : { label: 'Change responsible…', icon: UserCheck, separated: true, onClick: () => setPicking({ kind: 'responsible', row: r }) },
                          // Only an item's owner can hand it over, since ownership also decides who may delete it.
                          active.length >= 2 && !r.isPrivate && {
                            label: others(r.ownerUserId).length === 1 ? `Transfer ownership to ${others(r.ownerUserId)[0] === data.currentUserId ? 'me' : firstName(others(r.ownerUserId)[0])}` : 'Transfer ownership…',
                            icon: ArrowRightLeft,
                            separated: true,
                            disabled: r.ownerUserId !== data.currentUserId,
                            title: r.ownerUserId === data.currentUserId ? undefined : `Owned by ${firstName(r.ownerUserId)} — only they can transfer it`,
                            onClick: () =>
                              others(r.ownerUserId).length === 1 ? transferConfirm(r, others(r.ownerUserId)[0]) : setPicking({ kind: 'owner', row: r }),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Members" icon={Users} />
            <ul className="divide-y divide-slate-100">
              {hh.members.map((m) => {
                const u = raw.users.find((x) => x.id === m.userId)!
                return (
                  <li key={m.userId} className="flex items-center gap-3 px-5 py-3">
                    <Avatar userId={m.userId} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {u.name}
                        {u.id === data.currentUserId && <span className="font-normal text-slate-500"> (you)</span>}
                      </p>
                      <p className="truncate text-xs text-slate-500">{[u.relationship, u.email].filter(Boolean).join(' · ') || (roleOf(u, raw) === 'admin' ? 'Manages people & settings' : 'Member')}</p>
                    </div>
                    <Badge tone={roleOf(u, raw) === 'admin' ? 'blue' : 'slate'}>{roleOf(u, raw) === 'admin' ? 'Admin' : 'Member'}</Badge>
                    {isAdmin && u.id !== data.currentUserId && (
                      <RowMenu
                        items={[
                          { label: 'Remove from household', icon: Trash2, danger: true, onClick: () => removeConfirm(m.userId) },
                        ]}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Contributions this month" subtitle={modelCopy[hh.contributionModel].label} />
            <div className="space-y-5 px-5 py-4">
              {contributions.map((c) => {
                const used = c.salary ? (c.total / c.salary) * 100 : undefined
                return (
                  <div key={c.userId}>
                    <div className="flex items-center justify-between text-sm">
                      <Person userId={c.userId} />
                      <span className="tabular font-semibold text-slate-900">{money(c.total)}</span>
                    </div>
                    {used !== undefined ? (
                      <>
                        <div className="mt-1.5">
                          <ProgressBar value={used} tone={used > 100 ? 'warning' : 'brand'} />
                        </div>
                        <p className={cx('tabular mt-1 text-xs', used > 100 ? 'font-medium text-amber-700' : 'text-slate-500')}>
                          {Math.round(used)}% of {money(c.salary!)} salary used
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-brand-500" style={{ width: `${totalContrib ? (c.total / totalContrib) * 100 : 0}%` }} />
                        </div>
                        <p className="mt-1 text-xs text-slate-400">Add a salary in their profile to see how much of it is used.</p>
                      </>
                    )}
                    <p className="tabular mt-1 text-xs text-slate-500">
                      {money(c.paid)} bills & subscriptions · {money(c.saved)} savings · {money(c.vehicle)} vehicles
                    </p>
                  </div>
                )
              })}
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                {modelCopy[hh.contributionModel].detail} Fuel and service costs count for whoever paid for them.
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader title="How the household works" icon={Eye} />
            <ul className="list-disc space-y-2 py-4 pl-9 pr-5 text-sm text-slate-600">
              <li>Every profile on this login sees every bill, subscription, vehicle and savings goal in {hh.name}.</li>
              <li>Each item has an owner and one person responsible for paying or handling it.</li>
              <li>When anyone marks a bill paid, everyone sees the updated status.</li>
            </ul>
          </Card>
        </div>
      </div>

      <AddMemberModal open={adding} onClose={() => setAdding(false)} />
      {renaming && <RenameModal open current={hh.name} onClose={() => setRenaming(false)} onSave={renameHousehold} />}
      {picking && (
        <PersonPicker
          title={picking.kind === 'responsible' ? `Who is responsible for ${picking.row.title}?` : `Transfer ${picking.row.title} to…`}
          description={picking.kind === 'responsible' ? 'They’ll be the one expected to pay or handle it.' : 'The new owner will be the only one who can delete or transfer it.'}
          people={active.map((m) => m.userId)}
          current={picking.kind === 'responsible' ? picking.row.responsibleUserId : picking.row.ownerUserId}
          onClose={() => setPicking(null)}
          onPick={(id) => {
            const { kind, row } = picking
            setPicking(null)
            if (kind === 'responsible') setResponsible(moduleKind[row.module], row.id, id)
            else transferConfirm(row, id)
          }}
        />
      )}
      {confirmDialog}
      {itemActions.dialogs}
    </>
  )
}

/** Choose one member, e.g. a new responsible person or owner. The current one is shown but not selectable. */
function PersonPicker({
  title,
  description,
  people,
  current,
  onPick,
  onClose,
}: {
  title: string
  description: string
  people: Id[]
  current: Id
  onPick: (id: Id) => void
  onClose: () => void
}) {
  const { raw } = useStore()
  return (
    <Modal open onClose={onClose} title={title} description={description}>
      <ul className="-mx-2 space-y-1">
        {people.map((id) => {
          const u = raw.users.find((x) => x.id === id)
          const isCurrent = id === current
          return (
            <li key={id}>
              <button
                type="button"
                disabled={isCurrent}
                onClick={() => onPick(id)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left enabled:hover:bg-slate-50 disabled:cursor-default"
              >
                <Avatar userId={id} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">
                    {u?.name}
                    {id === raw.currentUserId && <span className="font-normal text-slate-500"> (you)</span>}
                  </span>
                  {u?.relationship && <span className="block text-xs text-slate-500">{u.relationship}</span>}
                </span>
                {isCurrent && <Badge>Current</Badge>}
              </button>
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
