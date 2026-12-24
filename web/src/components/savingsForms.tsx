import { useState } from 'react'
import { diffDays } from '../lib/dates'
import { money, savingsKindLabel } from '../lib/format'
import { goalSaved } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import { scheduleText, sipFrequencyLabel, monthlyEquivalent } from '../lib/sip'
import type { Id, ISODate, SavingsGoal, SavingsGoalKind, SipFrequency } from '../types'
import { ErrorText, NotificationTimeField, OwnerField, PrivateField, useMembers, useNotificationTime } from './forms'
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
  const [frequency, setFrequency] = useState<SipFrequency>(goal?.frequency ?? 'monthly')
  const [startDate, setStartDate] = useState<ISODate>(goal?.startDate ?? today)
  // Goals are always monthly; only SIPs choose how often.
  const freq: SipFrequency = sip ? frequency : 'monthly'
  const dated = freq !== 'monthly'
  const [targetDate, setTargetDate] = useState<ISODate | ''>(goal?.targetDate ?? '')
  const [initial, setInitial] = useState<number | ''>('')
  const [responsible, setResponsible] = useState<Id>(goal?.responsibleUserId ?? raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(!!goal?.isPrivate)
  const [owner, setOwner] = useState<Id>(goal?.ownerUserId ?? raw.currentUserId)
  const notifyAt = useNotificationTime(goal?.reminderTime)
  const [error, setError] = useState('')

  const saved = goal ? goalSaved(goal.id, raw.savingsTransactions) : Number(initial) || 0

  const save = () => {
    if (!name.trim()) return setError(sip ? 'Enter the fund or scheme name.' : 'Give the goal a name.')
    if (!sip && (target === '' || target <= 0)) return setError('Enter the target amount.')
    if (sip && target !== '' && target < 0) return setError('Target can’t be negative.')
    if (sip && (monthly === '' || monthly <= 0)) return setError('Enter the SIP instalment amount.')
    if (monthly === '' || monthly < 0) return setError('Enter how much you plan to set aside each month (0 is fine).')
    if (dated && !startDate) return setError('Choose the date of the first instalment.')
    if (targetDate && targetDate <= today) return setError('The target date should be in the future.')
    if (!goal && initial !== '' && initial < 0) return setError('Already-saved amount can’t be negative.')
    const id = saveSavingsGoal(
      {
        name: name.trim(),
        kind,
        targetAmount: target === '' ? 0 : target,
        plannedMonthly: monthly,
        contributionDay: dated ? Math.min(Number(startDate.slice(8, 10)), 28) : day,
        frequency: sip && freq !== 'monthly' ? freq : undefined,
        startDate: dated ? startDate : undefined,
        targetDate: targetDate || undefined,
        reminderTime: notifyAt.value,
        ownerUserId: owner,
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
  const perMonth = monthly === '' ? 0 : monthlyEquivalent({ plannedMonthly: monthly, frequency: freq } as SavingsGoal)
  if (dated && monthly) hint = `About ${money(Math.round(perMonth))} a month.`
  if (target && perMonth && target > saved) {
    const months = Math.ceil((target - saved) / perMonth)
    hint = `At ${money(Math.round(perMonth))} a month you’ll get there in about ${months} month${months === 1 ? '' : 's'}.`
    if (targetDate) {
      const monthsLeft = Math.max(Math.ceil(diffDays(today, targetDate) / 30.44), 1)
      const needed = Math.ceil((target - saved) / monthsLeft)
      if (needed > perMonth) hint = `To reach it by the target date you’d need about ${money(needed)} a month.`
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
        {sip && (
          <Field label="How often">
            <Select value={frequency} onChange={(e) => setFrequency(e.target.value as SipFrequency)}>
              {Object.entries(sipFrequencyLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={sip ? (dated ? 'SIP amount (each instalment)' : 'SIP amount (monthly)') : 'Planned each month'} hint={hint}>
          <MoneyInput value={monthly} onChange={setMonthly} />
        </Field>
        {dated ? (
          <Field label={freq === 'daily' ? 'Starts on' : 'First instalment'} hint={startDate ? `${scheduleText({ frequency: freq, startDate, contributionDay: day } as SavingsGoal, 'Debited')}${freq === 'daily' ? ' (Mon–Fri)' : ''}.` : undefined}>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
        ) : (
          <Field label={sip ? 'SIP date' : 'Contribution day'} hint={sip ? 'The day the instalment is debited each month.' : 'You’ll be reminded on this day each month.'}>
            <Select value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Day {d}
                </option>
              ))}
            </Select>
          </Field>
        )}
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
              <Toggle checked={autoDebit} onChange={setAutoDebit} label="Auto-debit (mandate set up)" description="Each instalment is recorded automatically on its debit date, and you’re reminded to keep the amount in your account." />
            </div>
          </>
        )}
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={goal?.ownerUserId} what={sip ? 'this SIP and its instalments' : 'this goal and its contributions'} className="sm:col-span-2" />
        <OwnerField value={owner} onChange={setOwner} savedOwner={goal?.ownerUserId} isPrivate={isPrivate} className="sm:col-span-2" />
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
        <NotificationTimeField {...notifyAt} what={sip ? 'SIP' : 'goal'} isPrivate={isPrivate} className="sm:col-span-2" />
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}
