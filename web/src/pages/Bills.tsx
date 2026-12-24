import { ExportMenu } from '../components/ExportMenu'
import { exportBills, exportPayments } from '../lib/export'
import { PaymentReceipt } from '../components/Receipts'
import { Archive, CalendarCog, CheckCircle2, Pause, Pencil, Play, Plus, Receipt, Search, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BillFormModal, OccurrenceEditModal, PaymentModal } from '../components/forms'
import { RowMenu } from '../components/RowMenu'
import { ItemMenu } from '../components/ItemMenu'
import { Badge, Button, Card, EmptyState, Input, PageHeader, Person, PersonName, Select, StatusBadge, Tabs, cx, useConfirm, type ConfirmOptions, PrivateMark } from '../components/ui'
import { addDays, formatDate, formatDateLong, relativeDay, sameMonth } from '../lib/dates'
import { billCategoryLabel, frequencyLabel, money, paymentMethodLabel } from '../lib/format'
import { allOccurrenceViews, nextDueFor, type OccurrenceView } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import type { AppData, Bill } from '../types'

type View = 'upcoming' | 'overdue' | 'paid' | 'all' | 'archived'

/** Confirmation text for permanently deleting a bill (used on the list and the detail page). */
export function billDeleteConfirm(bill: Bill, data: AppData, onDelete: () => void): ConfirmOptions {
  const pays = data.payments.filter((p) => p.itemKind === 'bill' && p.itemId === bill.id)
  const total = pays.reduce((s, p) => s + p.amount, 0)
  return {
    title: `Delete ${bill.name} permanently?`,
    confirmLabel: 'Delete permanently',
    onConfirm: onDelete,
    message: (
      <div className="space-y-2">
        <p>
          This removes the bill, its schedule{pays.length ? ` and ${pays.length} recorded payment${pays.length > 1 ? 's' : ''} (${money(total)})` : ''}. This can't be undone.
        </p>
        <p>It will disappear for every profile on this login.</p>
        {bill.status !== 'archived' && <p className="text-slate-500">If you no longer pay this bill, archive it instead to keep its payment history.</p>}
      </div>
    ),
  }
}

export function Bills() {
  const { data, today, setBillStatus, deleteBill } = useStore()
  const [confirm, confirmDialog] = useConfirm()
  const [view, setView] = useState<View>('upcoming')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [responsible, setResponsible] = useState('')
  const [paying, setPaying] = useState<OccurrenceView | null>(null)
  const [editingOcc, setEditingOcc] = useState<OccurrenceView | null>(null)
  const [editingBill, setEditingBill] = useState<Bill | 'new' | null>(null)

  const views = useMemo(() => allOccurrenceViews(data, today), [data, today])

  const matches = (b: Bill) =>
    (!query || b.name.toLowerCase().includes(query.toLowerCase())) &&
    (!category || b.category === category) &&
    (!responsible || b.responsibleUserId === responsible)

  const live = views.filter((v) => v.bill.status !== 'archived' && matches(v.bill))
  // One row per bill: its next unpaid due date within the timeline range (30 days by default).
  // Later periods (e.g. next month's electricity) appear once the current one is paid.
  const seen = new Set<string>()
  const upcoming = live.filter((v) => {
    if (v.status === 'paid' || v.status === 'overdue' || v.occurrence.dueDate > addDays(today, data.settings.timelineDays) || seen.has(v.bill.id)) return false
    seen.add(v.bill.id)
    return true
  })
  const overdue = live.filter((v) => v.status === 'overdue')
  const paid = live.filter((v) => v.status === 'paid').reverse()
  const bills = data.bills.filter((b) => b.status !== 'archived' && matches(b))
  const archived = data.bills.filter((b) => b.status === 'archived' && matches(b))

  const dueThisMonth = views.filter((v) => v.bill.status !== 'archived' && sameMonth(v.occurrence.dueDate, today))
  const monthTotal = dueThisMonth.reduce((s, v) => s + v.occurrence.amountDue, 0)
  const monthPaid = dueThisMonth.reduce((s, v) => s + Math.min(v.paid, v.occurrence.amountDue), 0)

  const people = data.users.filter((u) => data.bills.some((b) => b.responsibleUserId === u.id))

  return (
    <>
      <PageHeader
        title="Bills & Payments"
        description={`This month: ${money(monthPaid)} paid of ${money(monthTotal)} due.`}
        actions={
          <>
            <ExportMenu
              options={[
                { label: 'Bills', hint: `${data.bills.length}`, run: () => exportBills(data, today) },
                { label: 'Payment history', hint: `${data.payments.filter((p) => p.itemKind === 'bill').length}`, run: () => exportPayments(data, today, 'bill') },
              ]}
            />
            <Button icon={Plus} onClick={() => setEditingBill('new')}>
              Add bill
            </Button>
          </>
        }
      />

      <Card>
        <div className="px-5 pt-2">
          <Tabs
            value={view}
            onChange={setView}
            tabs={[
              { value: 'upcoming', label: 'Upcoming', count: upcoming.length },
              { value: 'overdue', label: 'Overdue', count: overdue.length },
              { value: 'paid', label: 'Paid', count: paid.length },
              { value: 'all', label: 'All bills', count: bills.length },
              { value: 'archived', label: 'Archived', count: archived.length },
            ]}
          />
        </div>
        <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search bills" className="pl-9" />
          </div>
          <Select value={category} onChange={(e) => setCategory(e.target.value)} className="sm:w-44">
            <option value="">All categories</option>
            {Object.entries(billCategoryLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select value={responsible} onChange={(e) => setResponsible(e.target.value)} className="sm:w-44">
            <option value="">Anyone responsible</option>
            {people.map((u) => (
              <option key={u.id} value={u.id}>
                {u.id === data.currentUserId ? 'Me' : u.name}
              </option>
            ))}
          </Select>
        </div>

        {(view === 'upcoming' || view === 'overdue' || view === 'paid') && (
          <OccurrenceTable
            rows={view === 'upcoming' ? upcoming : view === 'overdue' ? overdue : paid}
            empty={view === 'overdue' ? 'Nothing overdue — nice.' : view === 'paid' ? 'No payments recorded yet.' : `No bills due in the next ${data.settings.timelineDays} days.`}
            onPay={setPaying}
            onEdit={setEditingOcc}
          />
        )}
        {(view === 'all' || view === 'archived') && (
          <BillTable
            rows={view === 'all' ? bills : archived}
            views={views}
            onEdit={(b) => setEditingBill(b)}
            onStatus={setBillStatus}
            onDelete={(b) => confirm(billDeleteConfirm(b, data, () => deleteBill(b.id)))}
          />
        )}
      </Card>

      <PaymentModal view={paying} onClose={() => setPaying(null)} />
      <OccurrenceEditModal view={editingOcc} onClose={() => setEditingOcc(null)} />
      {confirmDialog}
      {editingBill && (
        <BillFormModal
          key={editingBill === 'new' ? 'new' : editingBill.id}
          open
          bill={editingBill === 'new' ? undefined : editingBill}
          onClose={() => setEditingBill(null)}
        />
      )}
    </>
  )
}

export function OccurrenceTable({
  rows,
  empty,
  onPay,
  onEdit,
  hideName,
}: {
  rows: OccurrenceView[]
  empty: string
  onPay: (v: OccurrenceView) => void
  onEdit: (v: OccurrenceView) => void
  hideName?: boolean
}) {
  const { today } = useStore()
  if (!rows.length) return <EmptyState icon={CheckCircle2} title={empty} />
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            {!hideName && <th className="px-5 py-2.5">Bill</th>}
            <th className="px-5 py-2.5">Due</th>
            <th className="px-5 py-2.5 text-right">Amount</th>
            <th className="px-5 py-2.5">Status</th>
            <th className="hidden px-5 py-2.5 md:table-cell">Responsible</th>
            <th className="px-5 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((v) => (
            <tr key={v.occurrence.id} className="hover:bg-slate-50/60">
              {!hideName && (
                <td className="px-5 py-3">
                  <Link to={`/bills/${v.bill.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                    {v.bill.name}
                  </Link>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                    {billCategoryLabel[v.bill.category]}
                  </div>
                </td>
              )}
              <td className="whitespace-nowrap px-5 py-3">
                <div className="text-slate-800">{formatDate(v.occurrence.dueDate)}</div>
                <div className={cx('text-xs', v.status === 'overdue' ? 'text-rose-600' : 'text-slate-500')}>
                  {/* A ₹0 period counts as paid without any payment, so it has no paid date. */}
                  {v.status === 'paid' ? (v.lastPaidOn ? `Paid ${formatDate(v.lastPaidOn)}` : 'Nothing to pay') : relativeDay(v.occurrence.dueDate, today)}
                  {v.occurrence.isException && ' · changed'}
                </div>
              </td>
              <td className="tabular whitespace-nowrap px-5 py-3 text-right">
                <div className="font-semibold text-slate-900">{money(v.occurrence.amountDue)}</div>
                {v.occurrence.estimated && <div className="text-xs text-slate-500">estimated</div>}
                {v.isPartial && <div className="text-xs text-amber-700">{money(v.remaining)} left</div>}
              </td>
              <td className="px-5 py-3">
                <StatusBadge status={v.status} partial={v.isPartial} />
              </td>
              <td className="hidden px-5 py-3 md:table-cell">
                <Person userId={v.bill.responsibleUserId} />
              </td>
              <td className="px-5 py-3">
                <div className="flex justify-end gap-1">
                  {v.status !== 'paid' && (
                    <>
                      <Button size="sm" variant="ghost" icon={CalendarCog} onClick={() => onEdit(v)} title="Change this period only" aria-label="Change this period only" />
                      <Button size="sm" variant="secondary" onClick={() => onPay(v)}>
                        {v.isPartial ? 'Pay rest' : 'Pay'}
                      </Button>
                    </>
                  )}
                  {!hideName && <ItemMenu target={{ kind: 'bill', id: v.bill.id, href: `/bills/${v.bill.id}` }} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BillTable({
  rows,
  views,
  onEdit,
  onStatus,
  onDelete,
}: {
  rows: Bill[]
  views: OccurrenceView[]
  onEdit: (b: Bill) => void
  onStatus: (id: string, s: Bill['status']) => void
  onDelete: (b: Bill) => void
}) {
  const { today, data } = useStore()
  const currentUserId = data.currentUserId
  if (!rows.length) return <EmptyState icon={Receipt} title="No bills here" />
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <th className="px-5 py-2.5">Bill</th>
            <th className="px-5 py-2.5">Frequency</th>
            <th className="px-5 py-2.5 text-right">Amount</th>
            <th className="px-5 py-2.5">Next due</th>
            <th className="hidden px-5 py-2.5 md:table-cell">Responsible</th>
            <th className="px-5 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((b) => {
            const next = nextDueFor(b.id, views)
            return (
              <tr key={b.id} className="hover:bg-slate-50/60">
                <td className="px-5 py-3">
                  <Link to={`/bills/${b.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                    {b.name}
                  </Link>
                  {b.isPrivate && <PrivateMark />}
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge>{billCategoryLabel[b.category]}</Badge>
                    {b.status === 'paused' && <Badge tone="amber">Paused</Badge>}
                    {b.priority === 'high' && <Badge tone="rose">High priority</Badge>}
                  </div>
                </td>
                <td className="px-5 py-3 text-slate-700">
                  {b.recurrence.frequency === 'custom' ? `Every ${b.recurrence.intervalDays} days` : frequencyLabel[b.recurrence.frequency]}
                </td>
                <td className="tabular whitespace-nowrap px-5 py-3 text-right">
                  <div className="font-semibold text-slate-900">{money(b.amount)}</div>
                  {b.amountType === 'variable' && <div className="text-xs text-slate-500">variable · est.</div>}
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-slate-700">
                  {next ? (
                    <>
                      <div>{formatDate(next.occurrence.dueDate)}</div>
                      <div className={cx('text-xs', next.status === 'overdue' ? 'text-rose-600' : 'text-slate-500')}>{relativeDay(next.occurrence.dueDate, today)}</div>
                    </>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="hidden px-5 py-3 md:table-cell">
                  <Person userId={b.responsibleUserId} />
                </td>
                <td className="px-5 py-3">
                  <div className="flex items-center justify-end gap-1">
                    {b.status === 'archived' && (
                      <Button size="sm" variant="secondary" onClick={() => onStatus(b.id, 'active')}>
                        Restore
                      </Button>
                    )}
                    <RowMenu
                      items={[
                        b.status !== 'archived' && { label: 'Edit', icon: Pencil, onClick: () => onEdit(b) },
                        b.status === 'paused' && { label: 'Resume', icon: Play, onClick: () => onStatus(b.id, 'active') },
                        b.status === 'active' && { label: 'Pause', icon: Pause, onClick: () => onStatus(b.id, 'paused') },
                        b.status !== 'archived' && { label: 'Archive', icon: Archive, onClick: () => onStatus(b.id, 'archived') },
                        {
                          label: 'Delete',
                          icon: Trash2,
                          danger: true,
                          separated: b.status !== 'archived',
                          disabled: b.ownerUserId !== currentUserId,
                          title: b.ownerUserId === currentUserId ? undefined : 'Only the owner can delete this',
                          onClick: () => onDelete(b),
                        },
                      ]}
                    />
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function PaymentHistory({ billId }: { billId: string }) {
  const { data } = useStore()
  const occ = new Map(data.occurrences.map((o) => [o.id, o]))
  const rows = data.payments
    .filter((p) => p.itemKind === 'bill' && p.itemId === billId)
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.recordedAt.localeCompare(a.recordedAt))
  if (!rows.length) return <EmptyState icon={Receipt} title="No payments yet" />
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <th className="px-5 py-2.5">Paid on</th>
            <th className="px-5 py-2.5">For period due</th>
            <th className="px-5 py-2.5 text-right">Amount</th>
            <th className="hidden px-5 py-2.5 sm:table-cell">Method</th>
            <th className="px-5 py-2.5">Paid by</th>
            <th className="px-5 py-2.5 text-right">Receipt</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((p) => {
            const o = p.occurrenceId ? occ.get(p.occurrenceId) : undefined
            return (
              <tr key={p.id}>
                <td className="whitespace-nowrap px-5 py-3 text-slate-800">
                  {formatDateLong(p.paidOn)}
                  {p.note && <div className="text-xs text-slate-500">{p.note}</div>}
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-slate-600">{o ? formatDateLong(o.dueDate) : '—'}</td>
                <td className="tabular whitespace-nowrap px-5 py-3 text-right font-semibold text-slate-900">
                  {money(p.amount)}
                  {o && p.amount < o.amountDue && <div className="text-xs font-normal text-amber-700">partial</div>}
                </td>
                <td className="hidden px-5 py-3 text-slate-600 sm:table-cell">{p.method ? paymentMethodLabel[p.method] : '—'}</td>
                <td className="px-5 py-3">
                  <Person userId={p.paidByUserId} />
                  {p.onBehalfOfUserId && (
                    <Link to="/settle-up" className={cx('mt-0.5 block text-xs hover:underline', p.owingQuery ? 'text-amber-700' : 'text-slate-500')}>
                      for <PersonName userId={p.onBehalfOfUserId} />
                      {p.owingQuery ? ' · queried' : ''}
                    </Link>
                  )}
                </td>
                <td className="px-5 py-3 text-right">
                  <PaymentReceipt payment={p} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
