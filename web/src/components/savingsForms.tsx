import { useState } from 'react'
import { diffDays } from '../lib/dates'
import { money, savingsKindLabel } from '../lib/format'
import { goalSaved } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import type { Id, ISODate, SavingsGoal, SavingsGoalKind } from '../types'
import { ErrorText, PrivateField, useMembers } from './forms'
import { Button, Field, Input, Modal, MoneyInput, Select, Toggle } from './ui'

/** Create or edit a savings goal. Maps to POST/PUT /api/savings-goals. */
export function GoalFormModal({
  goal,
  defaultKind = 'emergency',
  onClose,
  onSaved,
}: {
  goal?: SavingsGoal
  defaultKind?: SavingsGoalKind
  onClose: () => void
  onSaved?: (id: Id) => void
}) {
  const { raw, today, saveSavingsGoal } = useStore()
  const members = useMembers()
  const [name, setName] = useState(goal?.name ?? '')
  const [kind, setKind] = useState<SavingsGoalKind>(goal?.kind ?? defaultKind)
  const [target, setTarget] = useState<number | ''>(goal ? goal.targetAmount || '' : '')
  const [autoDebit, setAutoDebit] = useState(goal?.autoDebit ?? true)
  const [folio, setFolio] = useState(goal?.folio ?? '')
  const sip = kind === 'sip'
  const [monthly, setMonthly] = useState<number | ''>(goal?.plannedMonthly ?? '')
  const [day, setDay] = useState<number>(goal?.contributionDay ?? 5)
  const [targetDate, setTargetDate] = useState<ISODate | ''>(goal?.targetDate ?? '')
  const [initial, setInitial] = useState<number | ''>('')
  const [responsible, setResponsible] = useState<Id>(goal?.responsibleUserId ?? raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(!!goal?.isPrivate)
  const [error, setError] = useState('')

  const saved = goal ? goalSaved(goal.id, raw.savingsTransactions) : Number(initial) || 0

  const save = () => {
    if (!name.trim()) return setError(sip ? 'Enter the fund or scheme name.' : 'Give the goal a name.')
    if (!sip && (target === '' || target <= 0)) return setError('Enter the target amount.')
    if (sip && target !== '' && target < 0) return setError('Target can’t be negative.')
    if (sip && (monthly === '' || monthly <= 0)) return setError('Enter the SIP instalment amount.')
    if (monthly === '' || monthly < 0) return setError('Enter how much you plan to set aside each month (0 is fine).')
    if (targetDate && targetDate <= today) return setError('The target date should be in the future.')
    if (!goal && initial !== '' && initial < 0) return setError('Already-saved amount can’t be negative.')
    const id = saveSavingsGoal(
      {
        name: name.trim(),
        kind,
        targetAmount: target === '' ? 0 : target,
        plannedMonthly: monthly,
        contributionDay: day,
        targetDate: targetDate || undefined,
        ownerUserId: goal?.ownerUserId ?? raw.currentUserId,
        responsibleUserId: responsible,
        isPrivate,
        ...(sip ? { autoDebit, folio: folio.trim() || undefined } : { autoDebit: undefined, folio: undefined }),
      },
      goal?.id,
      goal ? undefined : Number(initial) || undefined,
    )
    onSaved?.(id)
    onClose()
  }

  // A quick feasibility hint while typing.
  let hint: string | undefined
  if (target && monthly && target > saved) {
    const months = Math.ceil((target - saved) / monthly)
    hint = `At ${money(monthly)} a month you’ll get there in about ${months} month${months === 1 ? '' : 's'}.`
    if (targetDate) {
      const monthsLeft = Math.max(Math.ceil(diffDays(today, targetDate) / 30.44), 1)
      const needed = Math.ceil((target - saved) / monthsLeft)
      if (needed > monthly) hint = `To reach it by the target date you’d need about ${money(needed)} a month.`
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={goal ? `Edit ${goal.name}` : sip ? 'Add a SIP' : 'New savings goal'}
      description="A tracker only — it never holds, moves or invests money."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>{goal ? 'Save changes' : sip ? 'Add SIP' : 'Create goal'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={sip ? 'Fund / scheme' : 'Name'}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={sip ? 'e.g. Nifty 50 Index Fund' : 'e.g. Emergency fund'} autoFocus />
        </Field>
        <Field label="Type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as SavingsGoalKind)}>
            {Object.entries(savingsKindLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={sip ? 'Target (optional)' : 'Target amount'} hint={sip ? 'Leave empty for an open-ended SIP.' : undefined}>
          <MoneyInput value={target} onChange={setTarget} placeholder={sip ? 'No target' : undefined} />
        </Field>
        <Field label="Target date (optional)">
          <Input type="date" value={targetDate} min={today} onChange={(e) => setTargetDate(e.target.value)} />
        </Field>
        <Field label={sip ? 'SIP amount (monthly)' : 'Planned each month'} hint={hint}>
          <MoneyInput value={monthly} onChange={setMonthly} />
        </Field>
        <Field label={sip ? 'SIP date' : 'Contribution day'} hint={sip ? 'The day the instalment is debited each month.' : 'You’ll be reminded on this day each month.'}>
          <Select value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                Day {d}
              </option>
            ))}
          </Select>
        </Field>
        {!goal && (
          <Field label={sip ? 'Already invested (optional)' : 'Already saved (optional)'} hint="Recorded as an opening entry today.">
            <MoneyInput value={initial} onChange={setInitial} placeholder="0" />
          </Field>
        )}
        {sip && (
          <>
            <Field label="Folio number (optional)">
              <Input value={folio} onChange={(e) => setFolio(e.target.value)} />
            </Field>
            <div className="sm:col-span-2">
              <Toggle checked={autoDebit} onChange={setAutoDebit} label="Auto-debit (mandate set up)" description="You’ll be reminded to keep the amount in your account instead of to invest it." />
            </div>
          </>
        )}
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={goal?.ownerUserId} what={sip ? 'this SIP and its instalments' : 'this goal and its contributions'} className="sm:col-span-2" />
        {members.length > 1 && !isPrivate && (
          <Field label="Responsible" hint="Who makes the monthly contribution.">
            <Select value={responsible} onChange={(e) => setResponsible(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}
