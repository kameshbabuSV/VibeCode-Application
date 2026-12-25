import type { AppData, Budget, Id, ISODate, UpiTransaction } from '../types'
import { otherIncomeIn } from './income'
import { endOfMonth, startOfMonth } from './dates'
import { instalmentDates, isInstalment } from './sip'
import { allOccurrenceViews } from './selectors'
import { countsAsSpending } from './upi'

export type BudgetLevel = 'ok' | 'warn' | 'over'

export interface BudgetStatus {
  budget: Budget
  spent: number
  percent: number
  level: BudgetLevel
  left: number
}

/** Everyday UPI spending: confirmed debits that aren't already counted as a bill or subscription payment, and aren't investments (SIP). */
export const everydaySpending = (t: UpiTransaction) => countsAsSpending(t) && !t.linkedPaymentId && t.category !== 'sip'

/** How each budget is doing in a month ("2026-12"). Warns at 80%, over at 100%. */
export function budgetStatuses(data: AppData, month: string): BudgetStatus[] {
  const list = data.upiTransactions.filter((t) => t.date.startsWith(month) && everydaySpending(t))
  return data.budgets
    .filter((b) => b.monthlyLimit > 0)
    .map((budget) => {
      const spent = list.filter((t) => !budget.category || t.category === budget.category).reduce((s, t) => s + t.amount, 0)
      const percent = (spent / budget.monthlyLimit) * 100
      return { budget, spent, percent, left: budget.monthlyLimit - spent, level: percent >= 100 ? 'over' : percent >= 80 ? 'warn' : 'ok' } as BudgetStatus
    })
    .sort((a, b) => (a.budget.category ? 1 : 0) - (b.budget.category ? 1 : 0) || b.percent - a.percent)
}

export interface MoneyFlow {
  /** Salaries plus other income this month. */
  income: number
  salaries: number
  /** Rent received, bonuses, interest… (the Income page). */
  otherIncome: number
  /** Bill and subscription payments, savings contributions, fuel and servicing, already paid this month. */
  paid: number
  /** Unpaid bills (overdue included), renewals and savings instalments still due by the end of the month. */
  due: number
  /** Everyday UPI spending so far this month. */
  spending: number
  /** income − paid − due − spending: what can still be spent this month. Negative when short. */
  left: number
  monthEnd: ISODate
  /** People whose salary is missing (so income is understated). */
  missingSalary: Id[]
}

/**
 * Real cash for the month of `today`: what came in, minus what has already gone out, minus what still has to go
 * out before the month ends. A yearly bill due this month counts in full; one due next month doesn't count at all.
 * With `onlyUserId`: that person's income, what they paid, and what they're responsible for.
 */
export function moneyFlow(data: AppData, today: ISODate, onlyUserId?: Id): MoneyFlow {
  const activeIds = data.household?.members.filter((m) => m.status === 'active').map((m) => m.userId) ?? [data.currentUserId]
  const people = data.users.filter((u) => (onlyUserId ? u.id === onlyUserId : activeIds.includes(u.id)))
  const salaries = people.reduce((s, u) => s + (u.salary ?? 0), 0)
  const otherIncome = people.reduce((s, u) => s + otherIncomeIn(data, today, u.id), 0)
  const income = salaries + otherIncome

  const month = today.slice(0, 7)
  const monthStart = startOfMonth(today)
  const monthEnd = endOfMonth(today)
  const inMonth = (d: ISODate) => d.startsWith(month)
  const by = (userId: Id | undefined) => !onlyUserId || userId === onlyUserId
  const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0)

  // Already paid this month.
  const payments = sum(data.payments.filter((p) => inMonth(p.paidOn) && by(p.paidByUserId)), (p) => p.amount)
  const contributions = sum(data.savingsTransactions.filter((t) => t.type === 'contribution' && inMonth(t.date) && by(t.byUserId)), (t) => t.amount)
  const vehicleOwner = new Map(data.vehicles.map((v) => [v.id, v.responsibleUserId]))
  const fuel = data.fuelLogs.filter((f) => inMonth(f.date) && f.date <= today && by(f.paidByUserId ?? vehicleOwner.get(f.vehicleId)))
  const servicing = data.maintenance.filter((m) => inMonth(m.date) && m.date <= today && by(vehicleOwner.get(m.vehicleId)))
  const paid = payments + contributions + sum(fuel, (f) => f.totalCost) + sum(servicing, (m) => m.cost)

  // Still due by the end of the month (what's overdue still has to be paid too).
  const bills = sum(
    allOccurrenceViews(data, today).filter((v) => v.bill.status === 'active' && v.remaining > 0 && v.occurrence.dueDate <= monthEnd && by(v.bill.responsibleUserId)),
    (v) => v.remaining,
  )
  const renewals = sum(data.subscriptions.filter((x) => x.status === 'active' && x.nextRenewalDate <= monthEnd && by(x.responsibleUserId)), (x) => x.price)
  const instalments = sum(
    data.savingsGoals.filter((g) => g.status === 'active' && by(g.responsibleUserId)),
    (g) => {
      const planned = instalmentDates(g, monthStart, monthEnd).length * g.plannedMonthly
      const done = sum(data.savingsTransactions.filter((t) => isInstalment(t, g) && inMonth(t.date)), (t) => t.amount)
      return Math.max(0, planned - done)
    },
  )
  const due = bills + renewals + instalments

  // Fuel fills logged on the Vehicles page are already in `paid`: then UPI fuel payments would count them twice.
  const spending = sum(
    data.upiTransactions.filter((t) => inMonth(t.date) && everydaySpending(t) && by(t.paidByUserId) && !(fuel.length && t.category === 'fuel')),
    (t) => t.amount,
  )
  return {
    income,
    salaries,
    otherIncome,
    paid,
    due,
    spending,
    left: income - paid - due - spending,
    monthEnd,
    missingSalary: people.filter((u) => !u.salary).map((u) => u.id),
  }
}
