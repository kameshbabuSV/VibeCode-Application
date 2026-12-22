import { Smartphone } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { money, paymentMethodLabel } from '../lib/format'
import { canSetUpiFor } from '../lib/settle'
import { isPhone, isUpiId, upiPayLink } from '../lib/upiPay'
import { useStore } from '../store/AppStore'
import type { Id, ISODate, PaymentMethod, SettleEntry } from '../types'
import { ReceiptPicker, uploadIfPicked } from './Receipts'
import { Button, Field, Input, Modal, MoneyInput, Select, Textarea } from './ui'

// Settle up forms. A line always means "owed by" owes "paid by" the amount.

/** Active household members (the same list the other forms offer). */
export function useHouseholdMembers() {
  const { raw } = useStore()
  const active = raw.household?.members.filter((m) => m.status === 'active').map((m) => m.userId) ?? [raw.currentUserId]
  return raw.users.filter((u) => active.includes(u.id))
}

function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
      {children}
    </p>
  ) : null
}

function MethodPicker({ value, onChange }: { value: PaymentMethod | ''; onChange: (v: PaymentMethod | '') => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as PaymentMethod | '')}>
      <option value="">Not specified</option>
      {Object.entries(paymentMethodLabel).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </Select>
  )
}

/** "On behalf of" on bill and subscription payments. Hidden when the account has one profile. */
export function OnBehalfField({
  payerId,
  responsibleId,
  what,
  amount,
  value,
  onChange,
  className,
}: {
  payerId: Id
  responsibleId: Id | undefined
  what: 'bill' | 'subscription'
  amount: number
  value: Id | ''
  onChange: (v: Id | '') => void
  className?: string
}) {
  const { raw } = useStore()
  const members = useHouseholdMembers()
  if (members.length < 2) return null
  const name = (id: Id) => (id === raw.currentUserId ? 'you' : (members.find((m) => m.id === id)?.name ?? 'someone'))
  const payerIsMe = payerId === raw.currentUserId
  const responsible = members.find((m) => m.id === responsibleId)
  const owes = value ? members.find((m) => m.id === value) : undefined
  const sentence = owes
    ? `Saving records that ${owes.id === raw.currentUserId ? 'you owe' : `${owes.name} owes`} ${name(payerId)} ${money(amount)}.`
    : responsible && responsible.id !== payerId
      ? `${responsible.name} is responsible for this ${what}. Nobody will owe ${name(payerId)} for this payment.`
      : undefined
  return (
    <Field
      label="On behalf of"
      className={className}
      hint={
        <>
          {owes && responsible && owes.id === responsible.id && <>{responsible.id === raw.currentUserId ? 'You are' : `${responsible.name} is`} responsible for this {what}. </>}
          {sentence}
        </>
      }
    >
      <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="On behalf of">
        <option value="">{payerIsMe ? 'Nobody (my own payment)' : `Nobody (${name(payerId)}’s own payment)`}</option>
        {members
          .filter((m) => m.id !== payerId)
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === raw.currentUserId ? 'You' : m.name}
            </option>
          ))}
      </Select>
    </Field>
  )
}

// ---------------------------------------------------------------- Paid on behalf

export function PaidOnBehalfModal({ open, entry, onClose }: { open: boolean; entry?: SettleEntry; onClose: () => void }) {
  return open ? <PaidOnBehalfForm key={entry?.id ?? 'new'} entry={entry} onClose={onClose} /> : null
}

function PaidOnBehalfForm({ entry, onClose }: { entry?: SettleEntry; onClose: () => void }) {
  const { raw, today, saveSettleEntry } = useStore()
  const members = useHouseholdMembers()
  const me = raw.currentUserId
  const [title, setTitle] = useState(entry?.title ?? '')
  const [amount, setAmount] = useState<number | ''>(entry?.amount ?? '')
  const [date, setDate] = useState<ISODate>(entry?.date ?? today)
  const [paidBy, setPaidBy] = useState<Id>(entry?.paidByUserId ?? me)
  const [owedBy, setOwedBy] = useState<Id | ''>(entry?.forUserId ?? '')
  const [method, setMethod] = useState<PaymentMethod | ''>(entry?.method ?? '')
  const [note, setNote] = useState(entry?.note ?? '')
  const [receipt, setReceipt] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const name = (id: Id) => (id === me ? 'you' : (members.find((m) => m.id === id)?.name ?? 'someone'))

  const submit = async () => {
    if (!title.trim()) return setError('Enter what was paid for, for example “Bus tickets to Chennai”.')
    if (amount === '' || amount <= 0) return setError('Enter the amount paid.')
    if (date > today) return setError("The date can't be in the future.")
    if (!owedBy) return setError('Choose who owes this amount.')
    if (owedBy === paidBy) return setError('The person who owes must be different from the person who paid.')
    setBusy(true)
    let uploaded = entry?.receipt
    try {
      uploaded = (await uploadIfPicked(receipt)) ?? uploaded
    } catch (e) {
      setBusy(false)
      return setError(`Receipt upload failed: ${e instanceof Error ? e.message : 'try again'}. Remove the receipt to save without it.`)
    }
    saveSettleEntry(
      { kind: 'expense', title: title.trim(), amount, date, paidByUserId: paidBy, forUserId: owedBy, method: method || undefined, note: note.trim() || undefined, receipt: uploaded },
      entry?.id,
    )
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={entry ? 'Edit paid on behalf' : 'Paid on behalf'}
      description="Someone paid for a cost another member is responsible for. The responsible member owes the payer the full amount."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? 'Uploading receipt…' : entry ? 'Save changes' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="What was paid for" className="sm:col-span-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bus tickets to Chennai" autoFocus />
        </Field>
        <Field label="Amount">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Paid by">
          <Select
            value={paidBy}
            onChange={(e) => {
              setPaidBy(e.target.value)
              if (owedBy === e.target.value) setOwedBy('')
            }}
          >
            {members.map((u) => (
              <option key={u.id} value={u.id}>
                {u.id === me ? 'You' : u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Owed by" hint={owedBy && amount ? `${name(owedBy) === 'you' ? 'You owe' : `${name(owedBy)} owes`} ${name(paidBy)} ${money(amount)}.` : 'The member responsible for this cost.'}>
          <Select value={owedBy} onChange={(e) => setOwedBy(e.target.value)} aria-label="Owed by">
            <option value="">Choose a member</option>
            {members
              .filter((m) => m.id !== paidBy)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === me ? 'You' : u.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Payment method">
          <MethodPicker value={method} onChange={setMethod} />
        </Field>
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="PNR, booking reference…" />
        </Field>
        <ReceiptPicker file={receipt} onChange={setReceipt} className="sm:col-span-2" />
      </div>
      {entry?.query && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Saving your changes answers {name(entry.query.byUserId)}’s query (“{entry.query.reason}”) and counts this entry again.
        </p>
      )}
      <Problem>{error}</Problem>
    </Modal>
  )
}

// ---------------------------------------------------------------- Settle

export function SettleModal({ from, to, owed, onClose }: { from: Id; to: Id; owed: number; onClose: () => void }) {
  const { raw, today, saveSettleEntry } = useStore()
  const me = raw.currentUserId
  const users = raw.users
  const payer = users.find((u) => u.id === from)
  const payee = users.find((u) => u.id === to)
  const [amount, setAmount] = useState<number | ''>(owed)
  const [date, setDate] = useState<ISODate>(today)
  const [method, setMethod] = useState<PaymentMethod | ''>(payee?.upiId ? 'upi' : '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const name = (id: Id) => (id === me ? 'You' : (users.find((u) => u.id === id)?.name ?? 'Someone'))
  const upiLink =
    payee?.upiId && isUpiId(payee.upiId) && typeof amount === 'number' && amount > 0
      ? upiPayLink({ upiId: payee.upiId, payeeName: payee.name, amount, note: 'KleanAspect settle up', currency: raw.settings.currency })
      : undefined

  const submit = () => {
    if (amount === '' || amount <= 0) return setError('Enter the amount paid back.')
    if (amount > owed + 0.005) return setError(`That's more than the ${money(owed)} owed. Enter ${money(owed)} or less.`)
    if (date > today) return setError("The date can't be in the future.")
    saveSettleEntry({ kind: 'settlement', amount, date, paidByUserId: from, forUserId: to, method: method || undefined, note: note.trim() || undefined })
    onClose()
  }

  const partial = typeof amount === 'number' && amount > 0 && amount < owed - 0.005
  return (
    <Modal
      open
      onClose={onClose}
      title="Settle up"
      description={`${name(from)} ${from === me ? 'owe' : 'owes'} ${to === me ? 'you' : name(to)} ${money(owed)}. Record what was paid back.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>{partial ? 'Record partial payment' : 'Record payment'}</Button>
        </>
      }
    >
      {from === me && payee && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
          {payee.upiId ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-emerald-900">Pay with a UPI app</p>
                  <p className="truncate text-xs text-emerald-800">To {payee.name} · {payee.upiId}</p>
                </div>
                {upiLink ? (
                  <a
                    href={upiLink}
                    onClick={() => setMethod('upi')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700"
                  >
                    <Smartphone className="size-4" /> Pay {money(amount as number)}
                  </a>
                ) : (
                  <span className="text-xs text-emerald-800">Enter the amount first</span>
                )}
              </div>
              <p className="mt-2 text-xs text-emerald-800">
                {isPhone()
                  ? 'Your UPI app opens with the amount filled in. Pay there, then come back and record the payment.'
                  : 'UPI apps open from a phone. On a computer, pay from your phone, then record it here.'}
              </p>
            </>
          ) : (
            <p className="text-sm text-emerald-900">
              {payee.name} hasn’t added a UPI ID yet. Pay them any way you like, then record it here. (They can add one in Settings → Profile.)
            </p>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Amount paid back" hint={partial ? `${money(owed - (amount as number))} will still be owed.` : undefined}>
          <MoneyInput value={amount} onChange={setAmount} autoFocus />
        </Field>
        <Field label="Paid on">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Payment method">
          <MethodPicker value={method} onChange={setMethod} />
        </Field>
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="UPI reference…" />
        </Field>
      </div>
      {payer && payee && <p className="mt-3 text-xs text-slate-500">Recorded as a payment from {payer.name} to {payee.name}. Either of you can query it if it’s wrong.</p>}
      <Problem>{error}</Problem>
    </Modal>
  )
}

// ---------------------------------------------------------------- Query

export function QueryModal({ title, onSubmit, onClose }: { title: string; onSubmit: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const submit = () => {
    if (!reason.trim()) return setError('Say briefly what’s wrong, so it can be fixed.')
    onSubmit(reason.trim())
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Query this entry"
      description={`“${title}” stops counting towards the balance until it’s fixed or confirmed.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Send query</Button>
        </>
      }
    >
      <Field label="What’s wrong?">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="The amount should be ₹950, not ₹1,200" autoFocus />
      </Field>
      <Problem>{error}</Problem>
    </Modal>
  )
}

// ---------------------------------------------------------------- Change who owes (bill / subscription payments)

export function ChangeOwerModal({ paymentId, onClose }: { paymentId: Id; onClose: () => void }) {
  const { raw, setPaymentOnBehalf } = useStore()
  const members = useHouseholdMembers()
  const payment = raw.payments.find((p) => p.id === paymentId)
  const [value, setValue] = useState<Id | ''>(payment?.onBehalfOfUserId ?? '')
  if (!payment) return null
  const payerName = payment.paidByUserId === raw.currentUserId ? 'you' : (members.find((m) => m.id === payment.paidByUserId)?.name ?? 'the payer')
  return (
    <Modal
      open
      onClose={onClose}
      title="Change who owes"
      description={`For the ${money(payment.amount)} paid by ${payerName}.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              setPaymentOnBehalf(payment.id, value || undefined)
              onClose()
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <Field label="On behalf of">
        <Select value={value} onChange={(e) => setValue(e.target.value)} aria-label="On behalf of">
          <option value="">Nobody (the payer’s own payment)</option>
          {members
            .filter((m) => m.id !== payment.paidByUserId)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.id === raw.currentUserId ? 'You' : m.name}
              </option>
            ))}
        </Select>
      </Field>
      {payment.owingQuery && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Saving answers the query on this payment (“{payment.owingQuery.reason}”).</p>}
    </Modal>
  )
}

// ---------------------------------------------------------------- From UPI payments

/** Bulk "Set For…": who the selected UPI payments were for. "Their own" removes them from Settle up. */
export function SetForModal({ ids, onClose, onDone }: { ids: Id[]; onClose: () => void; onDone?: () => void }) {
  const { raw, setUpiFor } = useStore()
  const members = useHouseholdMembers()
  const me = raw.currentUserId
  const rows = raw.upiTransactions.filter((t) => ids.includes(t.id))
  const eligible = rows.filter(canSetUpiFor)
  const [forUser, setForUser] = useState<Id | ''>('')
  const [error, setError] = useState('')
  const own = forUser === OWN
  const counted = own ? eligible : eligible.filter((t) => t.paidByUserId !== forUser)
  const total = counted.reduce((sum, t) => sum + t.amount, 0)
  const skipped = rows.length - eligible.length
  const name = (id: Id) => (id === me ? 'you' : (members.find((m) => m.id === id)?.name ?? 'someone'))

  const submit = () => {
    if (!forUser) return setError('Choose who these payments were for.')
    if (!eligible.length) return setError("None of the selected payments can be set.")
    if (own) for (const t of eligible) setUpiFor([t.id], t.paidByUserId)
    else setUpiFor(ids, forUser)
    onDone?.()
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Who were these for?"
      description={
        rows.length === 1
          ? `${money(rows[0].amount)} to ${rows[0].merchantNormalised} on ${rows[0].date}.`
          : `${rows.length} UPI payments. Payments made for someone else go to Settle up.`
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!eligible.length}>
            Save
          </Button>
        </>
      }
    >
      <Field
        label="For"
        hint={
          own
            ? 'Each payment counts as the payer’s own. Any Settle up entries made from them are removed.'
            : forUser && counted.length
              ? `${name(forUser) === 'you' ? 'You owe' : `${name(forUser)} owes`} the payer ${money(total)} in Settle up.`
              : undefined
        }
      >
        <Select value={forUser} onChange={(e) => setForUser(e.target.value)} aria-label="For">
          <option value="">Choose…</option>
          <option value={OWN}>The payer (their own)</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === me ? 'Me' : m.name}
            </option>
          ))}
        </Select>
      </Field>
      {skipped > 0 && (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          {skipped} of the selected {skipped === 1 ? 'payment is' : 'payments are'} left out: money received, private, or already a bill or subscription payment.
        </p>
      )}
      <Problem>{error}</Problem>
    </Modal>
  )
}

const OWN = '__own__'
