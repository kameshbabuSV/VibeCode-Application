import { HandCoins } from 'lucide-react'
import { useMemo } from 'react'
import { diffDays } from '../lib/dates'
import { money } from '../lib/format'
import { balances, owingLines } from '../lib/settle'
import { useStore } from '../store/AppStore'
import { Avatar, Card, CardHeader, TextLink } from './ui'

/** Unsettled for this many days: remind the two people involved on the dashboard. */
export const SETTLE_REMINDER_DAYS = 30

/** Dashboard reminder for the opened profile's balances that have been open a while. */
export function SettleAlert() {
  const { raw, today } = useStore()
  const me = raw.currentUserId
  const old = useMemo(
    () => balances(owingLines(raw)).filter((b) => (b.from === me || b.to === me) && diffDays(b.since, today) >= SETTLE_REMINDER_DAYS),
    [raw, me, today],
  )
  if (!old.length) return null
  const name = (id: string) => raw.users.find((u) => u.id === id)?.name ?? 'a removed profile'
  return (
    <Card className="border-amber-200">
      <CardHeader title="Time to settle up" subtitle={`Open for ${SETTLE_REMINDER_DAYS}+ days`} icon={HandCoins} action={<TextLink to="/settle-up">Settle up</TextLink>} />
      <ul className="space-y-2.5 px-5 py-4">
        {old.map((b) => (
          <li key={`${b.from}|${b.to}`} className="flex items-center gap-2.5 text-sm text-slate-700">
            <Avatar userId={b.from === me ? b.to : b.from} size="sm" />
            <span className="flex-1">
              {b.from === me ? `You owe ${name(b.to)}` : `${name(b.from)} owes you`} <span className="font-semibold text-slate-900">{money(b.amount)}</span>
            </span>
            <span className="text-xs text-amber-700">{diffDays(b.since, today)} days</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
