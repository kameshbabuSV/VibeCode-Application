import { Banknote, CalendarClock, CircleStop, Pencil, Plus, Repeat, Trash2, Wallet } from 'lucide-react'
import { useState } from 'react'
import { ErrorText, PrivateField, useMembers } from '../components/forms'
import { RowMenu } from '../components/RowMenu'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  MoneyInput,
  PageHeader,
  Person,
  PrivateMark,
  Select,
  StatCard,
  Textarea,
  Toggle,
  useConfirm,
  useDeletePermission,
} from '../components/ui'
import { addDays, addMonths, formatDate, startOfMonth } from '../lib/dates'
import { incomeKindLabel, money } from '../lib/format'
import { countsIn, isOngoing } from '../lib/income'
import { useStore } from '../store/AppStore'
import type { Id, Income as IncomeEntry, IncomeKind, ISODate } from '../types'

const monthName = (d: ISODate) => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))

/** Money coming in besides salaries: one-offs by month, and what comes every month. */
export function Income() {
  const { data, today, saveIncome, deleteIncome } = useStore()
  const [editing, setEditing] = useState<IncomeEntry | 'new' | null>(null)
  const [confirm, confirmDialog] = useConfirm()

  const salaries = data.users.reduce((s, u) => s + (u.salary ?? 0), 0)
  const thisMonth = data.incomes.filter((i) => countsIn(i, today))
  const otherThisMonth = thisMonth.reduce((s, i) => s + i.amount, 0)
  const monthly = data.incomes.filter((i) => i.repeatsMonthly).sort((a, b) => Number(isOngoing(b, today)) - Number(isOngoing(a, today)) || b.amount - a.amount)
  const ongoing = monthly.filter((i) => isOngoing(i, today))
  // One-offs, newest month first (the last 12 months).
  const since = addMonths(startOfMonth(today), -11)
  const oneOffs = data.incomes.filter((i) => !i.repeatsMonthly && i.receivedOn >= since).sort((a, b) => b.receivedOn.localeCompare(a.receivedOn))
  const months = [...new Set(oneOffs.map((i) => i.receivedOn.slice(0, 7)))]
  const yearTotal = oneOffs.reduce((s, i) => s + i.amount, 0)

  const remove = (i: IncomeEntry) =>
    confirm({ title: `Delete ${i.source}?`, message: 'It no longer counts towards any month.', confirmLabel: 'Delete', tone: 'danger', onConfirm: () => deleteIncome(i.id) })
  // Stopping keeps the months it already counted for.
  const stop = (i: IncomeEntry) => saveIncome({ ...i, endedOn: addDays(startOfMonth(today), -1) < i.receivedOn ? i.receivedOn : addDays(startOfMonth(today), -1) }, i.id)

  return (
    <>
      <PageHeader
        title="Income"
        description="Money coming in besides salaries: rent received, bonuses, interest, freelance work. It counts in Money this month."
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Add income
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
        <StatCard label="This month" value={money(salaries + otherThisMonth)} hint={`${money(salaries)} salaries + ${money(otherThisMonth)} other`} icon={Wallet} tone="brand" />
        <StatCard label="Every month" value={money(ongoing.reduce((s, i) => s + i.amount, 0))} hint={ongoing.length ? `${ongoing.length} regular source${ongoing.length > 1 ? 's' : ''}` : 'Nothing regular yet'} icon={Repeat} />
        <StatCard label="One-offs, last 12 months" value={money(yearTotal)} hint={`${oneOffs.length} entr${oneOffs.length === 1 ? 'y' : 'ies'}`} icon={Banknote} />
      </div>

      <Card className="mt-6">
        <CardHeader title="Every month" icon={Repeat} subtitle="Counts each month until you stop it." />
        {monthly.length ? (
          <ul className="divide-y divide-slate-100">
            {monthly.map((i) => (
              <IncomeRow key={i.id} income={i} onEdit={() => setEditing(i)} onDelete={() => remove(i)} onStop={isOngoing(i, today) ? () => stop(i) : undefined} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={Repeat} title="Nothing regular yet">
            Rent from a tenant or a monthly retainer? Add it once and tick Every month.
          </EmptyState>
        )}
      </Card>

      <Card className="mt-6">
        <CardHeader title="Received" icon={CalendarClock} subtitle="One-off income, by month." />
        {months.length ? (
          months.map((m) => {
            const list = oneOffs.filter((i) => i.receivedOn.startsWith(m))
            return (
              <section key={m} aria-label={monthName(`${m}-01`)}>
                <div className="flex items-baseline justify-between border-b border-slate-100 bg-slate-50/60 px-5 py-2 text-sm">
                  <span className="font-medium text-slate-700">{monthName(`${m}-01`)}</span>
                  <span className="tabular text-slate-600">{money(list.reduce((s, i) => s + i.amount, 0))}</span>
                </div>
                <ul className="divide-y divide-slate-100">
                  {list.map((i) => (
                    <IncomeRow key={i.id} income={i} onEdit={() => setEditing(i)} onDelete={() => remove(i)} />
                  ))}
                </ul>
              </section>
            )
          })
        ) : (
          <EmptyState icon={Banknote} title="No one-off income yet">
            A bonus, FD interest, a refund or a freelance payment: add it when it comes in.
          </EmptyState>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Salaries are set in each person’s profile (Settings), so don’t add them here too. Mark an entry Private to keep it to yourself.</p>

      {confirmDialog}
      {editing && <IncomeFormModal income={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function IncomeRow({ income: i, onEdit, onDelete, onStop }: { income: IncomeEntry; onEdit: () => void; onDelete: () => void; onStop?: () => void }) {
  const { today } = useStore()
  const del = useDeletePermission(i.ownerUserId)
  const stopped = i.repeatsMonthly && !isOngoing(i, today)
  return (
    <li className="flex items-start gap-3 px-5 py-3.5">
      <div className="mt-0.5 rounded-lg bg-emerald-50 p-2 text-emerald-600">
        <Banknote className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-slate-900">
          {i.source}
          {i.isPrivate && <PrivateMark />}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
          <Badge>{incomeKindLabel[i.kind]}</Badge>
          <Person userId={i.receivedByUserId} />
          <span>
            {i.repeatsMonthly
              ? stopped
                ? `Stopped after ${formatDate(i.endedOn!)}`
                : `Since ${formatDate(i.receivedOn)}`
              : formatDate(i.receivedOn)}
          </span>
        </div>
        {i.notes && <p className="mt-1 text-sm text-slate-600">{i.notes}</p>}
      </div>
      <div className="shrink-0 text-right">
        <p className={stopped ? 'tabular font-semibold text-slate-400' : 'tabular font-semibold text-emerald-700'}>+ {money(i.amount)}</p>
        {i.repeatsMonthly && <p className="text-xs text-slate-500">a month</p>}
      </div>
      <RowMenu
        items={[
          { label: 'Edit', icon: Pencil, onClick: onEdit },
          onStop && { label: 'Stopped coming in', icon: CircleStop, onClick: onStop },
          { label: 'Delete', icon: Trash2, onClick: onDelete, danger: true, separated: true, disabled: !del.allowed, title: del.reason },
        ]}
      />
    </li>
  )
}

function IncomeFormModal({ income, onClose }: { income?: IncomeEntry; onClose: () => void }) {
  const { raw, today, saveIncome } = useStore()
  const members = useMembers()
  const [source, setSource] = useState(income?.source ?? '')
  const [kind, setKind] = useState<IncomeKind>(income?.kind ?? 'bonus')
  const [amount, setAmount] = useState<number | ''>(income?.amount ?? '')
  const [receivedOn, setReceivedOn] = useState<ISODate>(income?.receivedOn ?? today)
  const [whose, setWhose] = useState<Id>(income?.receivedByUserId ?? raw.currentUserId)
  const [monthly, setMonthly] = useState(income?.repeatsMonthly ?? false)
  const [notes, setNotes] = useState(income?.notes ?? '')
  const [isPrivate, setIsPrivate] = useState(!!income?.isPrivate)
  const [error, setError] = useState('')

  const submit = () => {
    if (!source.trim()) return setError('Where did it come from?')
    if (amount === '' || amount <= 0) return setError('Enter the amount.')
    if (!receivedOn) return setError('Choose the date.')
    saveIncome(
      {
        source: source.trim(),
        kind,
        amount,
        receivedOn,
        receivedByUserId: isPrivate ? raw.currentUserId : whose,
        repeatsMonthly: monthly,
        endedOn: monthly ? income?.endedOn : undefined,
        notes: notes.trim() || undefined,
        isPrivate,
      },
      income?.id,
    )
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={income ? `Edit ${income.source}` : 'Add income'}
      description="Anything besides salaries. It counts in Money this month."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>{income ? 'Save changes' : 'Add income'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="From" className="sm:col-span-2">
          <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Rent from the flat, Diwali bonus, FD interest" autoFocus />
        </Field>
        <Field label="Kind">
          <Select value={kind} onChange={(e) => setKind(e.target.value as IncomeKind)}>
            {Object.entries(incomeKindLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={monthly ? 'Amount each month' : 'Amount'}>
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <div className="space-y-3 rounded-lg border border-slate-200 p-3 sm:col-span-2">
          <Toggle checked={monthly} onChange={setMonthly} label="Every month" description="Rent, a retainer, a pension: counts each month until you mark it stopped." />
        </div>
        <Field label={monthly ? 'First month (date it first came in)' : 'Received on'}>
          <Input type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
        </Field>
        {members.length > 1 && !isPrivate && (
          <Field label="Whose money">
            <Select value={whose} onChange={(e) => setWhose(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={income?.ownerUserId} what="this income" className="sm:col-span-2" />
        <Field label="Notes (optional)" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}
