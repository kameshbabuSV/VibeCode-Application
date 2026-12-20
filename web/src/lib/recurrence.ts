import type { BillingCycle, Frequency, ISODate, Recurrence } from '../types'
import { addDays, addMonths, dayOfMonth } from './dates'

const monthsPerStep: Partial<Record<Frequency, number>> = {
  monthly: 1,
  quarterly: 3,
  'half-yearly': 6,
  yearly: 12,
}

/** The k-th due date of a rule (k = 0 is the start date). Month-based rules keep
 *  the original day-of-month anchor so 31st doesn't drift to 28th forever. */
export function nthDate(rule: Recurrence, k: number): ISODate {
  const { frequency, startDate } = rule
  if (frequency === 'one-time') return startDate
  if (frequency === 'weekly') return addDays(startDate, 7 * k)
  if (frequency === 'custom') return addDays(startDate, (rule.intervalDays ?? 30) * k)
  return addMonths(startDate, (monthsPerStep[frequency] ?? 1) * k, dayOfMonth(startDate))
}

/** Every due date of the rule that falls within [from, to]. */
export function datesBetween(rule: Recurrence, from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = []
  if (rule.frequency === 'one-time') {
    if (rule.startDate >= from && rule.startDate <= to) out.push(rule.startDate)
    return out
  }
  for (let k = 0; k < 2000; k++) {
    const d = nthDate(rule, k)
    if (d > to || (rule.endDate && d > rule.endDate)) break
    if (d >= from) out.push(d)
  }
  return out
}

/** Normalises any amount + frequency to a monthly figure for budgeting. */
export function monthlyEquivalent(amount: number, frequency: Frequency | BillingCycle, intervalDays?: number): number {
  switch (frequency) {
    case 'weekly':
      return (amount * 52) / 12
    case 'monthly':
      return amount
    case 'quarterly':
      return amount / 3
    case 'half-yearly':
      return amount / 6
    case 'yearly':
      return amount / 12
    case 'custom':
      return (amount * 365) / 12 / (intervalDays ?? 30)
    case 'one-time':
      return 0
  }
}

export function nextRenewal(date: ISODate, cycle: BillingCycle): ISODate {
  const months = { monthly: 1, quarterly: 3, 'half-yearly': 6, yearly: 12 }[cycle]
  return addMonths(date, months)
}
