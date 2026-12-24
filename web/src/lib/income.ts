import type { AppData, Id, Income, ISODate } from '../types'

// Income besides salaries. A one-off counts in the month it came in; a monthly income counts every month
// from its first month until it stopped.

const monthOf = (d: ISODate) => d.slice(0, 7)

/** Counts in the month of `day` (any date in it). */
export function countsIn(i: Income, day: ISODate): boolean {
  const m = monthOf(day)
  if (!i.repeatsMonthly) return monthOf(i.receivedOn) === m
  return monthOf(i.receivedOn) <= m && (!i.endedOn || monthOf(i.endedOn) >= m)
}

/** A monthly income still coming in. */
export const isOngoing = (i: Income, today: ISODate) => i.repeatsMonthly && (!i.endedOn || monthOf(i.endedOn) >= monthOf(today))

/** Income besides salaries in the month of `day`, optionally one person's. */
export function otherIncomeIn(data: Pick<AppData, 'incomes'>, day: ISODate, onlyUserId?: Id): number {
  return data.incomes.filter((i) => countsIn(i, day) && (!onlyUserId || i.receivedByUserId === onlyUserId)).reduce((s, i) => s + i.amount, 0)
}
