import type { AppData, Bill, Id, ISODate, Subscription, UpiTransaction } from '../types'
import { addDays } from './dates'
import { allOccurrenceViews, type OccurrenceView } from './selectors'

// Suggests which imported UPI payments paid a bill or a subscription, so they can be marked paid in one tap.
// A suggestion needs a close amount and a date near the due date; a name or UPI ID match makes it stronger.
// Nothing is changed until the person accepts it.

export type MatchTarget =
  | { kind: 'bill'; occurrenceId: Id; bill: Bill; view: OccurrenceView; dueDate: ISODate; expected: number }
  | { kind: 'subscription'; subscriptionId: Id; sub: Subscription; dueDate: ISODate; expected: number }

export interface MatchSuggestion {
  tx: UpiTransaction
  target: MatchTarget
  score: number
  reasons: string[]
}

/** Paid up to this many days before the due date … */
const EARLY_DAYS = 25
/** … or this many after it. */
const LATE_DAYS = 20

const STOP = new Set(['THE', 'AND', 'BILL', 'BILLS', 'PAYMENT', 'MONTHLY', 'PLAN', 'FEE', 'FEES', 'RENT', 'EMI', 'LOAN', 'CARD', 'PVT', 'LTD', 'INDIA', 'PREMIUM'])

function words(text: string) {
  return text
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
}

const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000)

function scoreFor(tx: UpiTransaction, name: string, expected: number, dueDate: ISODate, variable: boolean, payeeUpiId?: string) {
  const reasons: string[] = []
  let score = 0
  const gap = daysBetween(tx.date, dueDate)
  if (gap < -EARLY_DAYS || gap > LATE_DAYS) return null

  const diff = Math.abs(tx.amount - expected)
  const exact = diff <= Math.max(1, expected * 0.005)
  const close = diff <= expected * (variable ? 0.3 : 0.05)
  const text = `${tx.merchantRaw} ${tx.merchantNormalised}`.toUpperCase()
  const upiHit = !!payeeUpiId && text.includes(payeeUpiId.toUpperCase())
  const nameHit = words(name).some((w) => text.includes(w))

  const hit = (points: number, reason: string) => {
    score += points
    reasons.push(reason)
  }
  if (upiHit) hit(4, 'paid to its UPI ID')
  if (nameHit) hit(2, 'name matches')
  if (exact) hit(3, 'same amount')
  else if (close) hit(1, 'similar amount')
  else if (!upiHit) return null
  if (Math.abs(gap) <= 5) hit(1, gap === 0 ? 'on the due date' : 'near the due date')
  // An exact amount on its own is a weak hint (₹499 could be anything), so it needs the date to be close too.
  if (score < 4) return null
  return { score, reasons }
}

export function findMatches(data: AppData, today: ISODate): MatchSuggestion[] {
  const txs = data.upiTransactions.filter(
    (t) => t.direction === 'debit' && !t.linkedPaymentId && !t.matchDismissed && t.reviewStatus !== 'excluded' && t.date >= addDays(today, -120),
  )
  if (!txs.length) return []

  const targets: MatchTarget[] = []
  for (const v of allOccurrenceViews(data, today)) {
    if (v.status === 'paid' || v.remaining <= 0 || v.bill.status === 'archived') continue
    targets.push({ kind: 'bill', occurrenceId: v.occurrence.id, bill: v.bill, view: v, dueDate: v.occurrence.dueDate, expected: v.remaining })
  }
  for (const s of data.subscriptions) {
    if (s.status !== 'active') continue
    targets.push({ kind: 'subscription', subscriptionId: s.id, sub: s, dueDate: s.nextRenewalDate, expected: s.price })
  }

  const all: MatchSuggestion[] = []
  for (const tx of txs) {
    for (const target of targets) {
      const r =
        target.kind === 'bill'
          ? scoreFor(tx, target.bill.name, target.expected, target.dueDate, target.bill.amountType === 'variable' || target.view.occurrence.estimated, target.bill.payeeUpiId)
          : scoreFor(tx, target.sub.name, target.expected, target.dueDate, false)
      if (r) all.push({ tx, target, ...r })
    }
  }

  // Best pairs first; each payment and each bill period is used once.
  all.sort((a, b) => b.score - a.score || Math.abs(daysBetween(a.tx.date, a.target.dueDate)) - Math.abs(daysBetween(b.tx.date, b.target.dueDate)))
  const usedTx = new Set<Id>()
  const usedTarget = new Set<string>()
  const out: MatchSuggestion[] = []
  for (const m of all) {
    const key = targetKey(m.target)
    if (usedTx.has(m.tx.id) || usedTarget.has(key)) continue
    usedTx.add(m.tx.id)
    usedTarget.add(key)
    out.push(m)
  }
  return out.sort((a, b) => b.tx.date.localeCompare(a.tx.date))
}

export const targetKey = (t: MatchTarget) => (t.kind === 'bill' ? `b:${t.occurrenceId}` : `s:${t.subscriptionId}`)
export const targetName = (t: MatchTarget) => (t.kind === 'bill' ? t.bill.name : t.sub.name)
