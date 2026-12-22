import { Link2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { formatDate } from '../lib/dates'
import { money } from '../lib/format'
import { findMatches, targetName, type MatchSuggestion } from '../lib/matching'
import { owerFor } from '../lib/settle'
import { useStore } from '../store/AppStore'
import { Badge, Button, Card, CardHeader, TextLink } from './ui'

/** "These UPI payments look like bill / subscription payments": accept to mark them paid. */
export function UpiMatches({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { data, today, linkUpiPayment, dismissUpiMatches } = useStore()
  const matches = useMemo(() => findMatches(data, today), [data, today])
  const [showAll, setShowAll] = useState(false)
  if (!matches.length) return null
  const shown = compact ? matches.slice(0, 3) : showAll ? matches : matches.slice(0, 5)
  // Settle up: a payment for a bill or subscription someone else is responsible for makes them owe the payer.
  const owerOf = (m: MatchSuggestion) => owerFor(m.target.kind === 'bill' ? m.target.bill : m.target.sub, m.tx.paidByUserId)
  const name = (id: string) => (id === data.currentUserId ? 'you' : (data.users.find((u) => u.id === id)?.name ?? 'someone'))
  const owing = matches.filter((m) => owerOf(m)).length

  const accept = (m: (typeof matches)[number]) =>
    linkUpiPayment(m.tx.id, m.target.kind === 'bill' ? { kind: 'bill', occurrenceId: m.target.occurrenceId } : { kind: 'subscription', subscriptionId: m.target.subscriptionId })

  return (
    <Card className={className}>
      <CardHeader
        title={`${matches.length} UPI payment${matches.length > 1 ? 's' : ''} look like bill payments`}
        subtitle="Confirm to mark the bill or subscription paid — no need to enter it twice."
        icon={Link2}
        action={
          !compact && matches.length > 1 ? (
            <Button size="sm" variant="secondary" onClick={() => matches.forEach(accept)} title={owing ? `${owing} of them will be added to Settle up` : undefined}>
              Confirm all{owing ? ` · ${owing} to Settle up` : ''}
            </Button>
          ) : compact ? (
            <TextLink to="/upi">{matches.length > 3 ? `All ${matches.length}` : 'UPI payments'}</TextLink>
          ) : undefined
        }
      />
      <ul className="divide-y divide-slate-100">
        {shown.map((m) => (
          <li key={m.tx.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <p className="text-slate-800">
                <span className="font-semibold">{money(m.tx.amount)}</span> to <span className="font-medium">{m.tx.merchantRaw}</span>
                <span className="text-slate-500"> on {formatDate(m.tx.date)}</span>
              </p>
              <p className="mt-0.5 text-slate-600">
                → {targetName(m.target)}{' '}
                <span className="text-slate-500">
                  ({m.target.kind === 'bill' ? 'due' : 'renews'} {formatDate(m.target.dueDate)}, {money(m.target.expected)})
                </span>
              </p>
              {owerOf(m) && (
                <p className="mt-0.5 text-xs text-brand-700">
                  {name(owerOf(m)!) === 'you' ? 'You' : name(owerOf(m)!)} will owe {name(m.tx.paidByUserId)} {money(m.tx.amount)} (Settle up)
                </p>
              )}
              <div className="mt-1 flex flex-wrap gap-1">
                {m.reasons.map((r) => (
                  <Badge key={r} tone="emerald">
                    {r}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button size="sm" variant="ghost" icon={X} onClick={() => dismissUpiMatches([m.tx.id])}>
                Not this
              </Button>
              <Button size="sm" onClick={() => accept(m)}>
                Mark paid
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {!compact && matches.length > 5 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full border-t border-slate-100 px-5 py-2.5 text-sm font-medium text-brand-600 hover:bg-slate-50">
          {showAll ? 'Show fewer' : `Show all ${matches.length}`}
        </button>
      )}
    </Card>
  )
}
