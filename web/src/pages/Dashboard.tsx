import { AlertTriangle, ArrowRight, CalendarRange, Car, CheckCircle2, House, PiggyBank, Plus, Repeat, Star, TrendingUp, User, Wallet, type LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ProductTour } from '../components/ProductTour'
import { DueRow } from '../components/DueRow'
import { QuickStart, StarterCard, useStarter } from '../components/QuickStart'
import { ItemMenu } from '../components/ItemMenu'
import { ReminderPrompt } from '../components/ReminderPrompt'
import { BudgetAlerts, MoneyFlowCard } from '../components/Budgets'
import { moneyFlow } from '../lib/budgets'
import { SettleAlert } from '../components/SettleAlert'
import { UpiMatches } from '../components/UpiMatches'
import { BillFormModal, PaymentModal, RenewModal, SubscriptionFormModal } from '../components/forms'
import { Avatar, Badge, Button, Card, CardHeader, Chips, EmptyState, PersonName, ProgressBar, StatCard, TextLink, cx } from '../components/ui'
import { addDays, formatDate, formatFullDate, relativeDay, sameMonth } from '../lib/dates'
import { documentTypeLabel, money } from '../lib/format'
import { scheduleText } from '../lib/sip'
import {
  dueItems,
  goalProgress,
  monthlyCommitments,
  sipSummary,
  type DueItem,
  type OccurrenceView,
} from '../lib/selectors'
import { useCurrentUser, useStore } from '../store/AppStore'
import type { DashboardScope, Ownership, Subscription } from '../types'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

type TimelineFilter = 'all' | 'bills' | 'subscriptions' | 'other'

const scopes: { value: DashboardScope; label: string; icon: LucideIcon; describe: (household: string) => string }[] = [
  { value: 'all', label: 'Whole household', icon: House, describe: (h) => `Everything in ${h}, whoever is responsible.` },
  { value: 'mine', label: 'My responsibilities', icon: User, describe: () => 'Only the items you are responsible for.' },
]

/** Segmented control for the dashboard scope. */
function ScopeSwitch({ value, onChange }: { value: DashboardScope; onChange: (v: DashboardScope) => void }) {
  return (
    <div role="radiogroup" aria-label="Dashboard scope" className="inline-flex rounded-lg bg-slate-200/70 p-0.5">
      {scopes.map((s) => (
        <button
          key={s.value}
          type="button"
          role="radio"
          aria-checked={value === s.value}
          onClick={() => onChange(s.value)}
          className={cx(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            value === s.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
          )}
        >
          <s.icon className="size-4" />
          {s.label}
        </button>
      ))}
    </div>
  )
}

export function Dashboard() {
  const { data, today, dashboardScope, setDashboardScope, markTourSeen } = useStore()
  const user = useCurrentUser()
  // The tour: the first time this profile opens the dashboard, or on request (Settings → "Take the tour" links to /?tour=1).
  const [params, setParams] = useSearchParams()
  // Unseen tours start by themselves, and stop if a sync brings in "seen" from another device.
  const [asked, setAsked] = useState(() => params.get('tour') === '1')
  const [closed, setClosed] = useState(false)
  // An empty household starts with the starter card; the tour waits until something is added (or it's skipped).
  const starter = useStarter()
  const touring = asked || (!user.tourSeenAt && !closed && !starter.show)
  const endTour = () => {
    setAsked(false)
    setClosed(true)
    markTourSeen()
    if (params.has('tour')) setParams({}, { replace: true })
  }
  const { settings } = data
  const me = data.currentUserId
  const household = data.household
  const inHousehold = !!household?.members.some((m) => m.userId === me && m.status === 'active')
  // With a single profile everything is "mine", so the switch is hidden.
  const scope: DashboardScope = inHousehold ? dashboardScope : 'all'
  const scopeInfo = scopes.find((s) => s.value === scope)!
  const [filter, setFilter] = useState<TimelineFilter>('all')
  const [paying, setPaying] = useState<OccurrenceView | null>(null)
  const [renewing, setRenewing] = useState<Subscription | null>(null)
  const [adding, setAdding] = useState<'bill' | 'sub' | null>(null)

  const allItems = useMemo(() => dueItems(data, today), [data, today])

  const recordInScope = (r: Ownership) => scope === 'all' || r.responsibleUserId === me
  const items = allItems.filter((i) => scope === 'all' || i.responsibleUserId === me)

  const windowEnd = addDays(today, settings.timelineDays)
  const open = items.filter((i) => !i.done)
  const overdue = open.filter((i) => i.dueDate < today)
  const upcoming = open.filter((i) => i.dueDate >= today && i.dueDate <= windowEnd)
  const money30 = upcoming.filter((i) => i.module === 'bills' || i.module === 'subscriptions')
  const overdueBills = overdue.filter((i) => i.module === 'bills')

  const important = open.filter(
    (i) =>
      i.module === 'bills' &&
      i.dueDate >= today &&
      i.dueDate <= addDays(today, settings.importantWindowDays) &&
      (i.occurrence?.occurrence.amountDue ?? 0) >= settings.importantThreshold,
  )

  // "Paid this month": by me (mine) or by anyone in the household (all).
  const paidThisMonth = data.payments
    .filter((p) => sameMonth(p.paidOn, today))
    .filter((p) => scope === 'all' || p.paidByUserId === me)
    .reduce((s, p) => s + p.amount, 0)
  const commitments = monthlyCommitments(data, today, scope === 'mine' ? me : undefined)
  const flow = useMemo(() => moneyFlow(data, today, scope === 'mine' ? me : undefined), [data, today, scope, me])

  // In "mine", point out overdue items someone else is responsible for.
  const othersOverdue =
    scope === 'mine' ? allItems.filter((i) => !i.done && i.dueDate < today && i.responsibleUserId && i.responsibleUserId !== me) : []
  const othersNames = [...new Set(othersOverdue.map((i) => data.users.find((u) => u.id === i.responsibleUserId)?.name.split(' ')[0]))].join(' and ')

  const timeline = upcoming.filter((i) =>
    filter === 'all' ? true : filter === 'other' ? i.module !== 'bills' && i.module !== 'subscriptions' : i.module === filter,
  )
  const groups = new Map<string, DueItem[]>()
  for (const i of timeline) groups.set(i.dueDate, [...(groups.get(i.dueDate) ?? []), i])
  const grouped = [...groups.entries()]

  const timelineChips = (
    <Chips
      value={filter}
      onChange={setFilter}
      options={[
        { value: 'all', label: 'All' },
        { value: 'bills', label: 'Bills' },
        { value: 'subscriptions', label: 'Subscriptions' },
        { value: 'other', label: 'Other' },
      ]}
    />
  )

  const rowActions = (i: DueItem) => {
    if (i.module === 'bills' && i.occurrence)
      return (
        <Button size="sm" variant="secondary" onClick={() => setPaying(i.occurrence!)}>
          Pay
        </Button>
      )
    if (i.module === 'subscriptions' && i.subscription && !i.subscription.trialEndsOn)
      return (
        <Button size="sm" variant="ghost" onClick={() => setRenewing(i.subscription!)}>
          Renewed
        </Button>
      )
    return null
  }

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">{formatFullDate(today)}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {greeting()}, {user.name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {starter.show
              ? 'Add what you pay and KleanAspect reminds you before each one is due.'
              : overdue.length > 0
              ? `${overdue.length} item${overdue.length > 1 ? 's need' : ' needs'} ${scope === 'mine' ? 'your ' : ''}attention and ${upcoming.length} coming up in the next ${settings.timelineDays} days.`
              : `${scope === 'mine' ? "You're" : 'All'} caught up. ${upcoming.length} items coming up in the next ${settings.timelineDays} days.`}
          </p>
        </div>
        <div className="flex gap-2" data-tour="add">
          <Button variant="secondary" icon={Repeat} onClick={() => setAdding('sub')}>
            Subscription
          </Button>
          <Button icon={Plus} onClick={() => setAdding('bill')}>
            Add bill
          </Button>
        </div>
      </div>

      <ReminderPrompt wait={touring} />
      {starter.show ? (
        <StarterCard onFinish={starter.finish} onAdded={starter.keepOpen} />
      ) : (
        <>
      <QuickStart />
      <UpiMatches compact className="mb-6" />

      {inHousehold && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <ScopeSwitch value={scope} onChange={setDashboardScope} />
          <p className="text-sm text-slate-500">{scopeInfo.describe(household!.name)}</p>
        </div>
      )}

      {/* Financial summary */}
      <div className="grid grid-cols-2 gap-3 lg:gap-4 xl:grid-cols-5" data-tour="summary">
        <StatCard
          className="col-span-2 xl:col-span-1"
          label="Left this month"
          value={flow.income ? (flow.left < 0 ? `− ${money(Math.round(-flow.left))}` : money(Math.round(flow.left))) : '—'}
          hint={
            flow.income ? (
              `${money(Math.round(flow.due))} more due by ${formatDate(flow.monthEnd)}`
            ) : (
              <>
                Add {scope === 'mine' ? 'your' : 'a'} salary in <Link to="/settings" className="font-medium text-brand-600">Settings</Link> to see this
              </>
            )
          }
          icon={Wallet}
          tone={!flow.income ? 'default' : flow.left < 0 ? 'danger' : 'success'}
        />
        <StatCard label={`Due in ${settings.timelineDays} days`} value={money(money30.reduce((s, i) => s + (i.amount ?? 0), 0))} hint={`${money30.length} bills & renewals`} icon={CalendarRange} tone="brand" />
        <StatCard
          label="Overdue"
          value={money(overdueBills.reduce((s, i) => s + (i.amount ?? 0), 0))}
          hint={overdueBills.length ? `${overdueBills.length} unpaid bill${overdueBills.length > 1 ? 's' : ''}` : 'Nothing overdue'}
          icon={AlertTriangle}
          tone={overdueBills.length ? 'danger' : 'default'}
        />
        <StatCard
          label="Paid this month"
          value={money(paidThisMonth)}
          hint={scope === 'mine' ? 'Payments you made' : 'Bills and subscriptions'}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Commitments"
          value={money(Math.round(commitments.total))}
          hint={`${scope === 'mine' ? 'Yours: ' : ''}bills, subscriptions, savings & vehicles, per month`}
          icon={TrendingUp}
        />
      </div>

      {othersOverdue.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-600">
          <AlertTriangle className="size-4 text-amber-500" />
          <span>
            {othersNames} {othersNames.includes(' and ') ? 'have' : 'has'} {othersOverdue.length} overdue item{othersOverdue.length > 1 ? 's' : ''} (
            {money(othersOverdue.reduce((s, i) => s + (i.amount ?? 0), 0))}) — not counted in your totals.
          </span>
          <button type="button" onClick={() => setDashboardScope('all')} className="font-medium text-brand-600 hover:text-brand-700">
            View household
          </button>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {overdue.length > 0 && (
            <Card className="border-rose-200">
              <CardHeader title={<span className="text-rose-700">Needs attention</span>} subtitle="Missed or unpaid commitments" icon={AlertTriangle} action={<TextLink to="/reminders">Reminder centre</TextLink>} />
              <div className="divide-y divide-slate-100">
                {overdue.map((i) => (
                  <DueRow key={i.id} item={i} actions={<>{rowActions(i)}<ItemMenu item={i} /></>} />
                ))}
              </div>
            </Card>
          )}

          <Card>
            <CardHeader
              title="Important upcoming bills"
              subtitle={`Unpaid bills of ${money(settings.importantThreshold)} or more in the next ${settings.importantWindowDays} days`}
              icon={Star}
              action={<TextLink to="/settings">Change threshold</TextLink>}
            />
            {important.length ? (
              <div className="divide-y divide-slate-100">
                {important.map((i) => (
                  <DueRow key={i.id} item={i} actions={<>{rowActions(i)}<ItemMenu item={i} /></>} />
                ))}
              </div>
            ) : (
              <EmptyState icon={CheckCircle2} title="No large bills coming up">
                Nothing at or above {money(settings.importantThreshold)} is due in this window.
              </EmptyState>
            )}
          </Card>

          <div data-tour="timeline">
          <Card>
            <CardHeader
              title="Coming up"
              subtitle={`Everything due in the next ${settings.timelineDays} days, smaller items included`}
              icon={CalendarRange}
              action={<div className="hidden shrink-0 sm:block">{timelineChips}</div>}
            />
            {/* On phones the filters get their own row instead of squeezing beside the title. */}
            <div className="border-b border-slate-100 px-5 py-2.5 sm:hidden">{timelineChips}</div>
            {grouped.length ? (
              <div>
                {grouped.map(([date, list]) => (
                  <div key={date}>
                    <div className="sticky top-0 flex items-center justify-between border-y border-slate-100 bg-slate-50 px-5 py-1.5 text-xs font-medium text-slate-500 first:border-t-0">
                      <span>
                        {relativeDay(date, today)} · {formatDate(date)}
                      </span>
                      <span className="tabular">{money(list.reduce((s, i) => s + (i.module === 'bills' || i.module === 'subscriptions' ? (i.amount ?? 0) : 0), 0))}</span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {list.map((i) => (
                        <DueRow key={i.id} item={i} showDate={false} highlight={i.module === 'bills' && i.isImportant} actions={<>{rowActions(i)}<ItemMenu item={i} /></>} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={CalendarRange} title="Nothing due in this window" />
            )}
          </Card>
          </div>
        </div>

        <div className="space-y-6">
          <BudgetAlerts />
          <SettleAlert />
          <MoneyFlowCard onlyUserId={scope === 'mine' ? me : undefined} />
          <HouseholdWidget items={allItems} />
          <SavingsWidget inScope={recordInScope} />
          <VehicleWidget inScope={recordInScope} />
        </div>
      </div>

        </>
      )}

      {touring && <ProductTour onClose={endTour} />}
      <PaymentModal view={paying} onClose={() => setPaying(null)} />
      <RenewModal sub={renewing} onClose={() => setRenewing(null)} />
      {adding === 'bill' && <BillFormModal open onClose={() => setAdding(null)} />}
      {adding === 'sub' && <SubscriptionFormModal open onClose={() => setAdding(null)} />}
    </>
  )
}

function HouseholdWidget({ items }: { items: DueItem[] }) {
  const { data, today } = useStore()
  const hh = data.household
  const isMember = hh?.members.some((m) => m.userId === data.currentUserId && m.status === 'active')
  if (!hh || !isMember)
    return (
      <Card>
        <CardHeader title="Household" icon={House} />
        <EmptyState icon={House} title="Running the home together?">
          Add a profile for your partner or family member to split who pays what.
        </EmptyState>
      </Card>
    )

  const thisMonth = items.filter((i) => sameMonth(i.dueDate, today) && (i.module === 'bills' || i.module === 'subscriptions'))
  const done = thisMonth.filter((i) => i.done).length
  // Next items within the timeline range, one per bill/subscription/goal (its earliest open date).
  const windowEnd = addDays(today, data.settings.timelineDays)
  const seen = new Set<string>()
  const next = items
    .filter((i) => {
      if (i.done || i.dueDate < today || i.dueDate > windowEnd || seen.has(i.href)) return false
      seen.add(i.href)
      return true
    })
    .slice(0, 4)
  const active = hh.members.filter((m) => m.status === 'active')

  return (
    <Card>
      <CardHeader title={hh.name} subtitle={`${active.length} members`} icon={House} action={<TextLink to="/household">Open</TextLink>} />
      <div className="px-5 py-4">
        <div className="flex items-center justify-between">
          <div className="flex -space-x-2">
            {active.map((m) => (
              <Avatar key={m.userId} userId={m.userId} />
            ))}
          </div>
          <span className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{done}</span> of {thisMonth.length} items done this month
          </span>
        </div>
        <div className="mt-3">
          <ProgressBar value={thisMonth.length ? (done / thisMonth.length) * 100 : 0} tone="success" />
        </div>
        {!next.length && <p className="mt-4 text-sm text-slate-500">Nothing due in the next {data.settings.timelineDays} days.</p>}
        <ul className="mt-4 space-y-2.5 empty:hidden">
          {next.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0">
                <Link to={i.href} className="block truncate font-medium text-slate-800 hover:text-brand-700">
                  {i.title}
                </Link>
                <span className="text-xs text-slate-500">
                  {relativeDay(i.dueDate, today)} · <PersonName userId={i.responsibleUserId} />
                </span>
              </span>
              {i.amount !== undefined && <span className="tabular shrink-0 text-slate-700">{money(i.amount)}</span>}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}

function SavingsWidget({ inScope }: { inScope: (r: Ownership) => boolean }) {
  const { data, today } = useStore()
  const goals = data.savingsGoals.filter((g) => g.status === 'active' && inScope(g)).slice(0, 3)
  return (
    <Card>
      <CardHeader title="Savings commitments" icon={PiggyBank} action={<TextLink to="/savings">All goals & SIPs</TextLink>} />
      {goals.length ? (
        <ul className="space-y-4 px-5 py-4">
          {goals.map((g) => {
            const p = goalProgress(g, data.savingsTransactions, today)
            if (g.targetAmount <= 0) {
              // Open-ended SIP: no progress bar, just what's been invested and the next instalment.
              const x = sipSummary(g, data.savingsTransactions)
              return (
                <li key={g.id}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <Link to={`/savings?g=${g.id}`} className="truncate font-medium text-slate-800 hover:text-brand-700">
                      {g.name}
                    </Link>
                    <Badge tone="blue">SIP</Badge>
                  </div>
                  <p className="tabular mt-1 text-xs text-slate-500">
                    {money(Math.round(x.value))} {x.hasValue ? 'value' : 'invested'} · {scheduleText(g, money(g.plannedMonthly))}
                  </p>
                </li>
              )
            }
            return (
              <li key={g.id}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <Link to={`/savings?g=${g.id}`} className="truncate font-medium text-slate-800 hover:text-brand-700">
                    {g.name}
                  </Link>
                  <span className="tabular shrink-0 text-xs text-slate-500">{Math.round(p.percent)}%</span>
                </div>
                <div className="mt-1.5">
                  <ProgressBar value={p.percent} tone={p.onTrack === false ? 'warning' : 'success'} />
                </div>
                <p className="tabular mt-1 text-xs text-slate-500">
                  {money(p.saved)} of {money(g.targetAmount)}
                  {p.onTrack === false && <span className="text-amber-700"> · behind plan</span>}
                </p>
              </li>
            )
          })}
        </ul>
      ) : (
        <EmptyState icon={Wallet} title="No active goals in this view" />
      )}
    </Card>
  )
}

function VehicleWidget({ inScope }: { inScope: (r: Ownership) => boolean }) {
  const { data, today } = useStore()
  const vehicles = data.vehicles.filter(inScope)
  if (!vehicles.length)
    return (
      <Card>
        <CardHeader title="Vehicles" icon={Car} action={<TextLink to="/vehicles">Details</TextLink>} />
        <EmptyState icon={Car} title={data.vehicles.length ? 'No vehicles in this view' : 'No vehicles yet'} />
      </Card>
    )
  const ids = new Set(vehicles.map((v) => v.id))
  const docs = data.vehicleDocuments.filter((d) => ids.has(d.vehicleId) && d.expiresOn <= addDays(today, 60)).sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))
  const services = vehicles
    .map((v) => ({ v, rec: data.maintenance.filter((m) => m.vehicleId === v.id && m.nextDueDate).sort((a, b) => a.date.localeCompare(b.date)).at(-1) }))
    .filter((x) => x.rec?.nextDueDate)
  const vName = (id: string) => data.vehicles.find((v) => v.id === id)?.name ?? ''
  return (
    <Card>
      <CardHeader title="Vehicles" icon={Car} action={<TextLink to="/vehicles">Details</TextLink>} />
      <ul className="divide-y divide-slate-100">
        {services.map(({ v, rec }) => (
          <li key={v.id} className="flex items-center justify-between gap-2 px-5 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="block font-medium text-slate-800">Next service · {v.name}</span>
              <span className="text-xs text-slate-500">{formatDate(rec!.nextDueDate!)} or {rec!.nextDueOdometer?.toLocaleString('en-IN')} km</span>
            </span>
            <Badge tone="slate">{relativeDay(rec!.nextDueDate!, today)}</Badge>
          </li>
        ))}
        {docs.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-2 px-5 py-2.5 text-sm">
            <span className="min-w-0">
              <span className="block font-medium text-slate-800">
                {documentTypeLabel[d.type]} · {vName(d.vehicleId)}
              </span>
              <span className="text-xs text-slate-500">{d.expiresOn < today ? 'Expired' : 'Expires'} {formatDate(d.expiresOn)}</span>
            </span>
            <Badge tone={d.expiresOn < today ? 'rose' : d.expiresOn <= addDays(today, 15) ? 'orange' : 'amber'}>{relativeDay(d.expiresOn, today)}</Badge>
          </li>
        ))}
      </ul>
      <div className="border-t border-slate-100 px-5 py-2.5">
        <Link to="/vehicles" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
          Fuel, service and documents <ArrowRight className="size-3" />
        </Link>
      </div>
    </Card>
  )
}
