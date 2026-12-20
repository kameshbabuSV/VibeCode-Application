import { Archive, ArrowLeft, CalendarClock, History, Pause, Pencil, Play, SearchX, ShieldCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { BillFormModal, OccurrenceEditModal, PaymentModal } from '../components/forms'
import { Badge, Button, Card, CardHeader, DeleteButton, EmptyState, Person, StatCard, Tabs, useConfirm } from '../components/ui'
import { addDays, formatDate, relativeDay } from '../lib/dates'
import { billCategoryLabel, frequencyLabel, money, paymentMethodLabel } from '../lib/format'
import { allOccurrenceViews, billMonthlyEquivalent, nextDueFor, type OccurrenceView } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import { billDeleteConfirm, OccurrenceTable, PaymentHistory } from './Bills'

export function BillDetail() {
  const { id } = useParams()
  const { data, today, setBillStatus, deleteBill } = useStore()
  const navigate = useNavigate()
  const [confirm, confirmDialog] = useConfirm()
  const bill = data.bills.find((b) => b.id === id)
  const [paying, setPaying] = useState<OccurrenceView | null>(null)
  const [editingOcc, setEditingOcc] = useState<OccurrenceView | null>(null)
  const [editing, setEditing] = useState(false)
  const [tab, setTab] = useState<'due' | 'paid' | 'history'>('due')

  const views = useMemo(() => allOccurrenceViews(data, today).filter((v) => v.bill.id === id), [data, today, id])

  if (!bill)
    return (
      <Card>
        <EmptyState icon={SearchX} title="Bill not found">
          It may have been removed.
          <div className="mt-3">
            <Link to="/bills" className="font-medium text-brand-600">
              Back to bills
            </Link>
          </div>
        </EmptyState>
      </Card>
    )

  const next = nextDueFor(bill.id, views)
  const yearPaid = data.payments.filter((p) => p.itemId === bill.id && p.paidOn.slice(0, 4) === today.slice(0, 4)).reduce((s, p) => s + p.amount, 0)
  const past = views.filter((v) => v.occurrence.dueDate < today)
  // Due: anything unpaid that's overdue or falls within the timeline range (30 days by default).
  // Paid periods move to their own tab.
  const horizon = addDays(today, data.settings.timelineDays)
  const due = views.filter((v) => v.status !== 'paid' && v.occurrence.dueDate <= horizon)
  const paidPeriods = views.filter((v) => v.status === 'paid').reverse()
  const recentActuals = past.filter((v) => !v.occurrence.estimated).slice(-6)
  const avg = recentActuals.length ? recentActuals.reduce((s, v) => s + v.occurrence.amountDue, 0) / recentActuals.length : 0

  return (
    <>
      <Link to="/bills" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Bills & Payments
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{bill.name}</h1>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge>{billCategoryLabel[bill.category]}</Badge>
            <Badge>{bill.recurrence.frequency === 'custom' ? `Every ${bill.recurrence.intervalDays} days` : frequencyLabel[bill.recurrence.frequency]}</Badge>
            <Badge tone={bill.amountType === 'variable' ? 'violet' : 'slate'}>{bill.amountType === 'variable' ? 'Variable amount' : 'Fixed amount'}</Badge>
            {bill.status !== 'active' && <Badge tone="amber">{bill.status === 'paused' ? 'Paused' : 'Archived'}</Badge>}
            {bill.priority === 'high' && <Badge tone="rose">High priority</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <DeleteButton
            ownerUserId={bill.ownerUserId}
            iconOnly={false}
            size="md"
            onClick={() =>
              confirm(
                billDeleteConfirm(bill, data, () => {
                  deleteBill(bill.id)
                  navigate('/bills', { replace: true })
                }),
              )
            }
          />
          {bill.status === 'archived' ? (
            <Button variant="secondary" onClick={() => setBillStatus(bill.id, 'active')}>
              Restore
            </Button>
          ) : (
            <>
              {bill.status === 'paused' ? (
                <Button variant="secondary" icon={Play} onClick={() => setBillStatus(bill.id, 'active')}>
                  Resume
                </Button>
              ) : (
                <Button variant="secondary" icon={Pause} onClick={() => setBillStatus(bill.id, 'paused')}>
                  Pause
                </Button>
              )}
              <Button variant="secondary" icon={Archive} onClick={() => setBillStatus(bill.id, 'archived')}>
                Archive
              </Button>
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
              {next && <Button onClick={() => setPaying(next)}>{next.isPartial ? 'Pay remaining' : 'Mark paid'}</Button>}
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          label={next?.status === 'overdue' ? 'Overdue since' : 'Next due'}
          value={next ? formatDate(next.occurrence.dueDate) : '—'}
          hint={next ? relativeDay(next.occurrence.dueDate, today) : bill.status === 'paused' ? 'Paused — no upcoming periods' : 'Nothing scheduled'}
          tone={next?.status === 'overdue' ? 'danger' : 'default'}
          icon={CalendarClock}
        />
        <StatCard label="Amount due" value={next ? money(next.remaining) : money(bill.amount)} hint={next?.occurrence.estimated ? 'Estimated — update when the bill arrives' : next?.isPartial ? `${money(next.paid)} already paid` : 'For the next period'} />
        <StatCard label={`Paid in ${today.slice(0, 4)}`} value={money(yearPaid)} hint={bill.recurrence.frequency !== 'one-time' ? `≈ ${money(Math.round(billMonthlyEquivalent(bill)))} per month` : 'One-time bill'} icon={History} />
        <StatCard
          label={bill.amountType === 'variable' ? 'Average (recent)' : 'Payment method'}
          value={bill.amountType === 'variable' ? money(Math.round(avg)) : bill.paymentMethod ? paymentMethodLabel[bill.paymentMethod] : '—'}
          hint={bill.amountType === 'variable' ? `Over the last ${recentActuals.length} bills` : undefined}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="px-5 pt-2">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'due', label: 'Due', count: due.length },
                { value: 'paid', label: 'Paid', count: paidPeriods.length },
                { value: 'history', label: 'Payment history' },
              ]}
            />
          </div>
          {tab === 'due' ? (
            <OccurrenceTable
              rows={due}
              empty={`Nothing due in the next ${data.settings.timelineDays} days.`}
              onPay={setPaying}
              onEdit={setEditingOcc}
              hideName
            />
          ) : tab === 'paid' ? (
            <OccurrenceTable rows={paidPeriods} empty="No periods paid yet." onPay={setPaying} onEdit={setEditingOcc} hideName />
          ) : (
            <>
              <PaymentHistory billId={bill.id} />
              <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Every payment is kept as its own record. Corrections are added as new entries, so history stays traceable.</p>
            </>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Ownership" icon={ShieldCheck} />
            <dl className="divide-y divide-slate-100 text-sm">
              {[
                ['Created by', <Person key="Created by" userId={bill.createdByUserId} />],
                ['Owner', <Person key="Owner" userId={bill.ownerUserId} />],
                ['Responsible', <Person key="Responsible" userId={bill.responsibleUserId} />],
              ].map(([k, v]) => (
                <div key={k as string} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-right text-slate-800">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <CardHeader title="Reminders & notes" icon={CalendarClock} />
            <div className="space-y-3 px-5 py-4 text-sm">
              <div className="flex flex-wrap gap-1.5">
                {bill.reminderDaysBefore.length ? (
                  bill.reminderDaysBefore.map((n) => <Badge key={n}>{n === 0 ? 'On due date' : `${n} day${n > 1 ? 's' : ''} before`}</Badge>)
                ) : (
                  <span className="text-slate-500">No reminders</span>
                )}
              </div>
              {bill.notes && <p className="rounded-lg bg-slate-50 p-3 text-slate-700">{bill.notes}</p>}
            </div>
          </Card>
        </div>
      </div>

      {confirmDialog}
      <PaymentModal view={paying} onClose={() => setPaying(null)} />
      <OccurrenceEditModal view={editingOcc} onClose={() => setEditingOcc(null)} />
      {editing && <BillFormModal open bill={bill} onClose={() => setEditing(false)} />}
    </>
  )
}
