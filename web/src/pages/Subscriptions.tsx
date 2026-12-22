import { ExportMenu } from '../components/ExportMenu'
import { exportPayments, exportSubscriptions } from '../lib/export'
import { PaymentReceipt } from '../components/Receipts'
import { ArrowLeft, Ban, CalendarClock, History, Lock, Pause, Pencil, Play, Plus, Repeat, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { RenewModal, SubscriptionFormModal } from '../components/forms'
import { RowMenu } from '../components/RowMenu'
import { Badge, Button, Card, CardHeader, Chips, ConfirmDialog, DeleteButton, EmptyState, PageHeader, Person, PersonName, StatCard, Tabs, cx, PrivateMark } from '../components/ui'
import { addDays, formatDate, formatDateLong, relativeDay } from '../lib/dates'
import { cycleLabel, money, paymentMethodLabel, subscriptionCategoryLabel } from '../lib/format'
import { subscriptionMonthly } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import type { Subscription, SubscriptionStatus } from '../types'

type View = 'active' | 'paused' | 'cancelled' | 'all'

export function Subscriptions() {
  const { data, today, setSubscriptionStatus } = useStore()
  const [view, setView] = useState<View>('active')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [editing, setEditing] = useState<Subscription | 'new' | null>(null)
  const [renewing, setRenewing] = useState<Subscription | null>(null)
  const [confirming, setConfirming] = useState<PendingAction | null>(null)

  const subs = data.subscriptions
  const active = subs.filter((s) => s.status === 'active')
  const monthly = active.reduce((s, x) => s + subscriptionMonthly(x), 0)
  const renewingSoon = active.filter((s) => s.nextRenewalDate <= addDays(today, 7))
  const trials = active.filter((s) => s.trialEndsOn)

  const rows = useMemo(
    () =>
      subs
        .filter((s) => view === 'all' || s.status === view)
        .filter((s) => scope === 'all' || s.responsibleUserId === data.currentUserId)
        .sort((a, b) => a.nextRenewalDate.localeCompare(b.nextRenewalDate)),
    [subs, view, scope, data.currentUserId],
  )

  return (
    <>
      <PageHeader
        title="Subscription Tracker"
        description="Memberships, renewals and trials — and what they really cost each month."
        actions={
          <>
            <ExportMenu
              options={[
                { label: 'Subscriptions', hint: `${data.subscriptions.length}`, run: () => exportSubscriptions(data, today) },
                { label: 'Renewal payments', hint: `${data.payments.filter((p) => p.itemKind === 'subscription').length}`, run: () => exportPayments(data, today, 'subscription') },
              ]}
            />
            <Button icon={Plus} onClick={() => setEditing('new')}>
              Add subscription
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Monthly total" value={money(Math.round(monthly))} hint="Active plans, yearly ones spread per month" icon={Repeat} tone="brand" />
        <StatCard label="Annual total" value={money(Math.round(monthly * 12))} hint={`${active.length} active subscriptions`} />
        <StatCard label="Renewing in 7 days" value={renewingSoon.length} hint={money(renewingSoon.reduce((s, x) => s + x.price, 0))} icon={CalendarClock} />
        <StatCard label="Trials ending" value={trials.length} hint={trials.length ? trials.map((t) => t.name).join(', ') : 'No active trials'} tone={trials.length ? 'danger' : 'default'} />
      </div>

      <Card className="mt-6">
        <div className="flex flex-col gap-3 px-5 pt-2 sm:flex-row sm:items-end sm:justify-between">
          <Tabs
            value={view}
            onChange={setView}
            tabs={[
              { value: 'active', label: 'Active', count: active.length },
              { value: 'paused', label: 'Paused', count: subs.filter((s) => s.status === 'paused').length },
              { value: 'cancelled', label: 'Cancelled', count: subs.filter((s) => s.status === 'cancelled').length },
              { value: 'all', label: 'All', count: subs.length },
            ]}
          />
          {data.users.length > 1 && (
            <div className="pb-2">
              <Chips
                value={scope}
                onChange={setScope}
                options={[
                  { value: 'all', label: 'Everyone' },
                  { value: 'mine', label: 'I pay' },
                ]}
              />
            </div>
          )}
        </div>
        {rows.length ? (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {rows.map((s) => (
              <SubscriptionRow
                key={s.id}
                sub={s}
                onEdit={() => setEditing(s)}
                onRenew={() => setRenewing(s)}
                onStatus={(st) => setSubscriptionStatus(s.id, st)}
                onCancel={() => setConfirming({ kind: 'cancel', sub: s })}
                onDelete={() => setConfirming({ kind: 'delete', sub: s })}
              />
            ))}
          </ul>
        ) : (
          <EmptyState icon={Repeat} title="No subscriptions here" />
        )}
      </Card>

      <RenewModal sub={renewing} onClose={() => setRenewing(null)} />
      <SubscriptionConfirm action={confirming} onClose={() => setConfirming(null)} />
      {editing && (
        <SubscriptionFormModal key={editing === 'new' ? 'new' : editing.id} open sub={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

interface PendingAction {
  kind: 'cancel' | 'delete'
  sub: Subscription
}

/** Confirmation before cancelling or permanently deleting a subscription. */
function SubscriptionConfirm({ action, onClose, onDeleted }: { action: PendingAction | null; onClose: () => void; onDeleted?: () => void }) {
  const { data, setSubscriptionStatus, deleteSubscription } = useStore()
  if (!action) return null
  const { sub, kind } = action
  const charges = data.payments.filter((p) => p.itemKind === 'subscription' && p.itemId === sub.id)
  const total = charges.reduce((s, p) => s + p.amount, 0)

  if (kind === 'cancel')
    return (
      <ConfirmDialog
        open
        onClose={onClose}
        title={`Cancel ${sub.name}?`}
        confirmLabel="Cancel subscription"
        cancelLabel="Keep subscription"
        onConfirm={() => setSubscriptionStatus(sub.id, 'cancelled')}
        message={
          <div className="space-y-2">
            <p>
              It moves to <strong className="text-slate-800">Cancelled</strong> and stops appearing in renewals, reminders and your monthly total. Its renewal history is kept, and you can reactivate it later.
            </p>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">This only updates your records. Remember to cancel with {sub.name} as well{sub.autoRenew !== 'no' ? ' so you are not charged again' : ''}.</p>
          </div>
        }
      />
    )

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={`Delete ${sub.name} permanently?`}
      confirmLabel="Delete permanently"
      onConfirm={() => {
        deleteSubscription(sub.id)
        onDeleted?.()
      }}
      message={
        <div className="space-y-2">
          <p>
            This removes the subscription{charges.length ? ` and its ${charges.length} recorded charge${charges.length > 1 ? 's' : ''} (${money(total)})` : ''}. This can't be undone.
          </p>
          <p>It will disappear for every profile on this login.</p>
          {sub.status !== 'cancelled' && <p className="text-slate-500">If you've only stopped using it, cancel it instead to keep the history.</p>}
        </div>
      }
    />
  )
}

// Well-known services get a colour close to their brand; everything else gets a stable colour from its name.
const knownColors: [match: RegExp, color: string][] = [
  [/netflix/i, 'bg-red-600'],
  [/prime/i, 'bg-blue-600'],
]

function Logo({ name }: { name: string }) {
  const palette = ['bg-rose-500', 'bg-violet-500', 'bg-sky-500', 'bg-emerald-500', 'bg-amber-500', 'bg-indigo-500', 'bg-teal-500']
  const color =
    knownColors.find(([re]) => re.test(name))?.[1] ?? palette[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % palette.length]
  return <span className={cx('flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white', color)}>{name[0]}</span>
}

function SubscriptionRow({
  sub,
  onEdit,
  onRenew,
  onStatus,
  onCancel,
  onDelete,
}: {
  sub: Subscription
  onEdit: () => void
  onRenew: () => void
  onStatus: (s: SubscriptionStatus) => void
  onCancel: () => void
  onDelete: () => void
}) {
  const { today, data } = useStore()
  const soon = sub.status === 'active' && sub.nextRenewalDate <= addDays(today, 7)
  return (
    <li className={cx('flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center', sub.status !== 'active' && 'opacity-70')}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Logo name={sub.name} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link to={`/subscriptions/${sub.id}`} className="font-medium text-slate-900 hover:text-brand-700">
              {sub.name}
            </Link>
            {sub.isPrivate && <PrivateMark />}
            {sub.trialEndsOn && <Badge tone="orange">Trial</Badge>}
            {sub.status !== 'active' && <Badge tone={sub.status === 'cancelled' ? 'rose' : 'amber'}>{sub.status === 'cancelled' ? 'Cancelled' : 'Paused'}</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {subscriptionCategoryLabel[sub.category]} · auto-renew {sub.autoRenew === 'unknown' ? 'unknown' : sub.autoRenew === 'yes' ? 'on' : 'off'}
            {sub.paymentMethod && ` · ${paymentMethodLabel[sub.paymentMethod]}`}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-6 sm:justify-end">
        <div className="text-right">
          <div className="tabular font-semibold text-slate-900">
            {money(sub.price)}
            <span className="text-xs font-normal text-slate-500"> / {cycleLabel[sub.billingCycle]}</span>
          </div>
          {sub.billingCycle !== 'monthly' && <div className="tabular text-xs text-slate-500">≈ {money(Math.round(subscriptionMonthly(sub)))} / month</div>}
        </div>
        <div className="w-28 text-right">
          {sub.status === 'active' ? (
            <>
              <div className={cx('text-sm', soon ? 'font-medium text-orange-600' : 'text-slate-700')}>{relativeDay(sub.nextRenewalDate, today)}</div>
              <div className="text-xs text-slate-500">
                {sub.trialEndsOn ? 'trial ends' : 'renews'} {formatDate(sub.nextRenewalDate)}
              </div>
            </>
          ) : (
            <span className="text-sm text-slate-400">—</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {sub.status === 'active' && !sub.trialEndsOn && (
            <Button size="sm" variant="secondary" onClick={onRenew}>
              Renewed
            </Button>
          )}
          {sub.status === 'active' && sub.trialEndsOn && (
            <Button size="sm" variant="secondary" icon={Ban} onClick={onCancel}>
              Cancel trial
            </Button>
          )}
          <RowMenu
            items={[
              { label: 'Edit', icon: Pencil, onClick: onEdit },
              sub.status === 'active' && { label: 'Pause', icon: Pause, onClick: () => onStatus('paused') },
              sub.status === 'paused' && { label: 'Resume', icon: Play, onClick: () => onStatus('active') },
              sub.status === 'cancelled' && { label: 'Reactivate', icon: Play, onClick: () => onStatus('active') },
              sub.status !== 'cancelled' && !sub.trialEndsOn && { label: 'Cancel subscription', icon: Ban, onClick: onCancel },
              {
                label: 'Delete',
                icon: Trash2,
                danger: true,
                separated: true,
                disabled: sub.ownerUserId !== data.currentUserId,
                title: sub.ownerUserId === data.currentUserId ? undefined : 'Only the owner can delete this',
                onClick: onDelete,
              },
            ]}
          />
        </div>
      </div>
    </li>
  )
}

export function SubscriptionDetail() {
  const { id } = useParams()
  const { data, today, setSubscriptionStatus } = useStore()
  const navigate = useNavigate()
  const sub = data.subscriptions.find((s) => s.id === id)
  const [editing, setEditing] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const [confirming, setConfirming] = useState<PendingAction | null>(null)

  if (!sub)
    return (
      <Card>
        <EmptyState icon={Lock} title="Subscription not found">
          It may have been removed.
        </EmptyState>
      </Card>
    )

  const payments = data.payments.filter((p) => p.itemKind === 'subscription' && p.itemId === sub.id).sort((a, b) => b.paidOn.localeCompare(a.paidOn))
  const history = [...sub.priceHistory].reverse()

  return (
    <>
      <Link to="/subscriptions" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Subscription Tracker
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-center gap-3">
          <Logo name={sub.name} />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {sub.name}
              {sub.isPrivate && <PrivateMark />}
            </h1>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge>{subscriptionCategoryLabel[sub.category]}</Badge>
              <Badge tone={sub.status === 'active' ? 'emerald' : sub.status === 'paused' ? 'amber' : 'rose'}>{sub.status[0].toUpperCase() + sub.status.slice(1)}</Badge>
              {sub.trialEndsOn && <Badge tone="orange">Free trial</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <DeleteButton ownerUserId={sub.ownerUserId} iconOnly={false} size="md" onClick={() => setConfirming({ kind: 'delete', sub })} />
          {sub.status !== 'cancelled' && (
            <Button variant="danger" icon={Ban} onClick={() => setConfirming({ kind: 'cancel', sub })}>
              {sub.trialEndsOn ? 'Cancel trial' : 'Cancel subscription'}
            </Button>
          )}
          {sub.status === 'active' ? (
            <Button variant="secondary" icon={Pause} onClick={() => setSubscriptionStatus(sub.id, 'paused')}>
              Pause
            </Button>
          ) : (
            <Button variant="secondary" icon={Play} onClick={() => setSubscriptionStatus(sub.id, 'active')}>
              Reactivate
            </Button>
          )}
          <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
            Edit
          </Button>
          {sub.status === 'active' && <Button onClick={() => setRenewing(true)}>Mark renewed</Button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Price" value={money(sub.price)} hint={`per ${cycleLabel[sub.billingCycle]}`} />
        <StatCard label="Monthly equivalent" value={money(Math.round(subscriptionMonthly(sub)))} hint="For budgeting — actual charge stays as above" />
        <StatCard
          label={sub.trialEndsOn ? 'Trial ends' : 'Next renewal'}
          value={sub.status === 'active' ? formatDate(sub.nextRenewalDate) : '—'}
          hint={sub.status === 'active' ? relativeDay(sub.nextRenewalDate, today) : 'Not renewing'}
          icon={CalendarClock}
        />
        <StatCard label="Spent to date" value={money(payments.reduce((s, p) => s + p.amount, 0))} hint={`${payments.length} charges recorded`} icon={History} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Renewal history" icon={History} />
          {payments.length ? (
            <ul className="divide-y divide-slate-100">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between px-5 py-3 text-sm">
                  <span className="text-slate-700">
                    {formatDateLong(p.paidOn)}
                    {p.onBehalfOfUserId && (
                      <Link to="/settle-up" className={cx('block text-xs hover:underline', p.owingQuery ? 'text-amber-700' : 'text-slate-500')}>
                        Paid by <PersonName userId={p.paidByUserId} /> for <PersonName userId={p.onBehalfOfUserId} />
                        {p.owingQuery ? ' · queried' : ''}
                      </Link>
                    )}
                  </span>
                  <span className="text-slate-500">{p.method ? paymentMethodLabel[p.method] : ''}</span>
                  <span className="flex items-center gap-4">
                    <span className="tabular font-semibold text-slate-900">{money(p.amount)}</span>
                    <PaymentReceipt payment={p} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={History} title="No charges recorded yet" />
          )}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Price history" />
            <ul className="divide-y divide-slate-100 text-sm">
              {history.map((h, i) => (
                <li key={h.effectiveOn + i} className="flex items-center justify-between px-5 py-2.5">
                  <span className="text-slate-600">From {formatDateLong(h.effectiveOn)}</span>
                  <span className="tabular font-medium text-slate-900">
                    {money(h.price)}
                    {i < history.length - 1 && history[i + 1].price !== h.price && (
                      <span className={cx('ml-1.5 text-xs', h.price > history[i + 1].price ? 'text-rose-600' : 'text-emerald-600')}>
                        {h.price > history[i + 1].price ? '▲' : '▼'} {money(Math.abs(h.price - history[i + 1].price))}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Details" />
            <dl className="divide-y divide-slate-100 text-sm">
              {[
                ['Owner', <Person key="Owner" userId={sub.ownerUserId} />],
                ['Responsible', <Person key="Responsible" userId={sub.responsibleUserId} />],
                ['Auto-renew', sub.autoRenew === 'unknown' ? 'Not sure' : sub.autoRenew === 'yes' ? 'Yes' : 'No'],
                ['Payment method', sub.paymentMethod ? paymentMethodLabel[sub.paymentMethod] : '—'],
                ['Reminders', sub.reminderDaysBefore.length ? sub.reminderDaysBefore.map((n) => `${n}d`).join(', ') + ' before' : 'None'],
              ].map(([k, v]) => (
                <div key={k as string} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-right text-slate-800">{v}</dd>
                </div>
              ))}
            </dl>
            {sub.notes && <p className="mx-5 mb-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{sub.notes}</p>}
          </Card>
        </div>
      </div>

      {editing && <SubscriptionFormModal open sub={sub} onClose={() => setEditing(false)} />}
      <RenewModal sub={renewing ? sub : null} onClose={() => setRenewing(false)} />
      <SubscriptionConfirm action={confirming} onClose={() => setConfirming(null)} onDeleted={() => navigate('/subscriptions', { replace: true })} />
    </>
  )
}
