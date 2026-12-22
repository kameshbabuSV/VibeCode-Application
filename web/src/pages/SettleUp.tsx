import { ArrowRight, BadgeCheck, CheckCircle2, CircleHelp, HandCoins, Paperclip, Pencil, Plus, Trash2, Undo2, UserPen, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { RowMenu } from '../components/RowMenu'
import { ChangeOwerModal, PaidOnBehalfModal, QueryModal, SettleModal, useHouseholdMembers } from '../components/settleForms'
import { Avatar, Badge, Button, Card, CardHeader, Chips, EmptyState, PageHeader, Select, StatCard, cx, useConfirm } from '../components/ui'
import { diffDays, formatDate, formatDateLong, formatMonth } from '../lib/dates'
import { money, paymentMethodLabel } from '../lib/format'
import { openReceipt } from '../lib/receipts'
import { balances, markSettleSeen, netFor, newForMe, owingLines, readSettleSeen, type OwingLine, type PairBalance } from '../lib/settle'
import { useStore } from '../store/AppStore'
import type { Id, SettleEntry } from '../types'

type StatusFilter = 'all' | 'queried'

export function SettleUp() {
  const { raw, today } = useStore()
  const me = raw.currentUserId
  const members = useHouseholdMembers()
  const lines = useMemo(() => owingLines(raw), [raw])
  const pairs = useMemo(() => balances(lines), [lines])
  const net = netFor(pairs, me)

  // "New for you": what others recorded since this profile last opened the page (kept for this visit).
  const [seenAt] = useState(() => readSettleSeen(me))
  useEffect(() => markSettleSeen(me), [me])
  const fresh = newForMe(lines, me, seenAt)

  const [adding, setAdding] = useState<SettleEntry | 'new' | null>(null)
  const [settling, setSettling] = useState<PairBalance | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [month, setMonth] = useState('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const months = [...new Set(lines.map((l) => l.date.slice(0, 7)))].sort().reverse()
  const queried = lines.filter((l) => l.query)
  const history = lines.filter((l) => (month === 'all' || l.date.startsWith(month)) && (status === 'all' || l.query))

  if (members.length < 2)
    return (
      <>
        <PageHeader title="Settle up" description="Who owes whom in the household." />
        <Card>
          <EmptyState icon={Users} title="Settle up needs two or more profiles">
            When one member pays for something another member is responsible for, KleanAspect keeps track of who owes whom. Add a household member in{' '}
            <Link to="/household" className="font-medium text-brand-600 hover:text-brand-700">
              Household
            </Link>{' '}
            to start.
          </EmptyState>
        </Card>
      </>
    )

  return (
    <>
      <PageHeader
        title="Settle up"
        description="When someone pays for a cost another member is responsible for, the responsible member owes them. Balances between two people are netted."
        actions={
          <Button icon={Plus} onClick={() => setAdding('new')}>
            Paid on behalf
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
        <StatCard
          label={net >= 0 ? 'You are owed' : 'You owe'}
          value={money(Math.abs(net))}
          hint={net === 0 ? 'All square' : 'Across the household'}
          icon={HandCoins}
          tone={net > 0 ? 'success' : net < 0 ? 'danger' : 'default'}
        />
        <StatCard label="Open balances" value={pairs.length} hint={pairs.length ? 'Between members' : 'Everyone is settled'} icon={Users} tone={pairs.length ? 'brand' : 'success'} />
        <StatCard
          label="Queried"
          value={queried.length}
          hint={queried.length ? 'Not counted until resolved' : 'Nothing disputed'}
          icon={CircleHelp}
          tone={queried.length ? 'danger' : 'default'}
        />
      </div>

      {fresh.length > 0 && (
        <Card className="mt-6 border-brand-200">
          <CardHeader title={`New for you (${fresh.length})`} subtitle="Recorded by others since your last visit. Query anything that isn’t right." icon={BadgeCheck} />
          <ul className="divide-y divide-slate-100">
            {fresh.map((l) => (
              <LineRow key={l.key} line={l} onEdit={setAdding} />
            ))}
          </ul>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader title="Balances" icon={HandCoins} />
        {pairs.length ? (
          <ul className="divide-y divide-slate-100">
            {pairs.map((p) => {
              const key = `${p.from}|${p.to}`
              const old = diffDays(p.since, today)
              return (
                <li key={key} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center -space-x-1.5">
                      <Avatar userId={p.from} />
                      <Avatar userId={p.to} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-900">
                        <Name id={p.from} /> {p.from === me ? 'owe' : 'owes'} <Name id={p.to} lower /> <span className="font-semibold">{money(p.amount)}</span>
                      </p>
                      <p className={cx('text-xs', old >= 30 ? 'text-amber-700' : 'text-slate-500')}>
                        Unsettled since {formatDateLong(p.since)}
                        {old >= 30 && ` · ${old} days`}
                      </p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
                      {open === key ? 'Hide details' : 'Details'}
                    </Button>
                    <Button size="sm" onClick={() => setSettling(p)}>
                      Settle
                    </Button>
                  </div>
                  {open === key && (
                    <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">
                      {p.lines.map((l) => (
                        <LineRow key={l.key} line={l} onEdit={setAdding} compact />
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="flex items-center gap-3 px-5 py-6 text-sm text-emerald-700">
            <CheckCircle2 className="size-5" /> All settled. Nobody owes anyone.
          </div>
        )}
        {queried.length > 0 && (
          <p className="border-t border-slate-100 px-5 py-3 text-xs text-amber-800">
            {queried.length} queried {queried.length === 1 ? 'entry isn’t' : 'entries aren’t'} counted until fixed or confirmed.{' '}
            <button className="font-medium underline" onClick={() => setStatus('queried')}>
              Show
            </button>
          </p>
        )}
      </Card>

      <Card className="mt-6">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
          <h2 className="mr-auto text-sm font-semibold text-slate-900">History</h2>
          <Chips
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: 'All' },
              { value: 'queried', label: `Queried (${queried.length})` },
            ]}
          />
          <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" className="w-auto">
            <option value="all">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {formatMonth(`${m}-01`)}
              </option>
            ))}
          </Select>
        </div>
        {history.length ? (
          <ul className="divide-y divide-slate-100">
            {history.map((l) => (
              <LineRow key={l.key} line={l} onEdit={setAdding} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={HandCoins} title={lines.length ? 'Nothing here' : 'Nothing recorded yet'}>
            {lines.length
              ? null
              : 'Use “Paid on behalf” when you pay for something another member is responsible for. Bill and subscription payments made for someone else show up here too.'}
          </EmptyState>
        )}
      </Card>

      <PaidOnBehalfModal open={adding !== null} entry={adding === 'new' || adding === null ? undefined : adding} onClose={() => setAdding(null)} />
      {settling && <SettleModal from={settling.from} to={settling.to} owed={settling.amount} onClose={() => setSettling(null)} />}
    </>
  )
}

/** "You" / a member's name. */
function Name({ id, lower }: { id: Id; lower?: boolean }) {
  const { raw } = useStore()
  if (id === raw.currentUserId) return <span className="font-medium">{lower ? 'you' : 'You'}</span>
  return <span className="font-medium">{raw.users.find((u) => u.id === id)?.name ?? 'A removed profile'}</span>
}

function LineRow({ line, compact, onEdit }: { line: OwingLine; compact?: boolean; onEdit: (e: SettleEntry) => void }) {
  const { raw, isAdmin, queryOwing, clearOwingQuery, deleteSettleEntry } = useStore()
  const navigate = useNavigate()
  const me = raw.currentUserId
  const [querying, setQuerying] = useState(false)
  const [changingOwer, setChangingOwer] = useState(false)
  const [confirm, dialog] = useConfirm()
  const settlement = line.kind === 'settlement'
  const iOwe = line.forUserId === me
  const isPayer = line.paidByUserId === me || line.createdByUserId === me
  const canManage = isPayer || isAdmin
  const raisedByMe = line.query?.byUserId === me
  const method = line.entry?.method ?? line.payment?.method
  const receipt = line.entry?.receipt ?? line.payment?.receipt

  const summary = settlement ? (
    <>
      <Name id={line.paidByUserId} /> paid <Name id={line.forUserId} lower /> back
    </>
  ) : (
    <>
      <Name id={line.paidByUserId} /> paid for <Name id={line.forUserId} lower />
    </>
  )

  return (
    <li className={cx('flex flex-wrap items-start gap-3', compact ? 'px-3 py-2.5' : 'px-5 py-3.5', line.query && 'bg-amber-50/50')}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
          {line.href ? (
            <Link to={line.href} className="hover:text-brand-700">
              {line.title}
            </Link>
          ) : (
            line.title
          )}
          {settlement && <Badge tone="emerald">Settlement</Badge>}
          {line.entry?.upiTransactionId && <Badge tone="violet">From UPI</Badge>}
          {line.payment && <Badge tone="sky">{line.payment.itemKind === 'bill' ? 'Bill payment' : 'Subscription'}</Badge>}
          {line.query && (
            <Badge tone="amber" icon={CircleHelp}>
              Queried
            </Badge>
          )}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          {summary} · {formatDate(line.date)}
          {method && ` · ${paymentMethodLabel[method]}`}
          {line.entry?.note && ` · ${line.entry.note}`}
        </p>
        {line.query && (
          <p className="mt-1 text-xs text-amber-800">
            <Name id={line.query.byUserId} />: “{line.query.reason}”
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className={cx('text-sm font-semibold tabular-nums', line.query ? 'text-slate-400 line-through' : 'text-slate-900')}>{money(line.amount)}</span>
        {iOwe && !line.query && !settlement && (
          <Button size="sm" variant="secondary" onClick={() => setQuerying(true)}>
            Query
          </Button>
        )}
        <RowMenu
          items={[
            receipt && { label: 'Open receipt', icon: Paperclip, onClick: () => void openReceipt(receipt) },
            line.query && canManage && !raisedByMe && { label: 'Confirm it’s correct', icon: BadgeCheck, onClick: () => clearOwingQuery(line.key) },
            line.query && raisedByMe && { label: 'Withdraw my query', icon: Undo2, onClick: () => clearOwingQuery(line.key) },
            iOwe && !line.query && settlement && { label: 'Query', icon: CircleHelp, onClick: () => setQuerying(true) },
            line.entry && canManage && !settlement && { label: 'Edit', icon: Pencil, onClick: () => onEdit(line.entry!) },
            line.payment && canManage && { label: 'Change who owes', icon: UserPen, onClick: () => setChangingOwer(true) },
            !!line.href && { label: `Open ${line.payment?.itemKind === 'bill' ? 'bill' : 'subscription'}`, icon: ArrowRight, onClick: () => navigate(line.href!) },
            line.entry &&
              canManage && {
                label: 'Delete',
                icon: Trash2,
                danger: true,
                separated: true,
                onClick: () =>
                  confirm({
                    title: settlement ? 'Delete this settle-up payment?' : `Delete “${line.title}”?`,
                    message: settlement ? 'The balance goes back to what it was before this payment.' : 'It’s removed from the balance and the history.',
                    confirmLabel: 'Delete',
                    tone: 'danger',
                    onConfirm: () => deleteSettleEntry(line.entry!.id),
                  }),
              },
          ]}
        />
      </div>
      {querying && <QueryModal title={line.title} onSubmit={(reason) => queryOwing(line.key, reason)} onClose={() => setQuerying(false)} />}
      {changingOwer && line.payment && <ChangeOwerModal paymentId={line.payment.id} onClose={() => setChangingOwer(false)} />}
      {dialog}
    </li>
  )
}
