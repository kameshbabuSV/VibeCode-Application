import type { AppData, Budget, Id, ISODate, UpiTransaction } from '../types'
import { otherIncomeIn } from './income'
import { monthlyCommitments } from './selectors'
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
  commitments: number
  spending: number
  left: number
  /** People whose salary is missing (so income is understated). */
  missingSalary: Id[]
}

/** Income (salaries and other income) vs monthly commitments vs this month's everyday UPI spending. */
export function moneyFlow(data: AppData, today: ISODate, onlyUserId?: Id): MoneyFlow {
  const activeIds = data.household?.members.filter((m) => m.status === 'active').map((m) => m.userId) ?? [data.currentUserId]
  const people = data.users.filter((u) => (onlyUserId ? u.id === onlyUserId : activeIds.includes(u.id)))
  const salaries = people.reduce((s, u) => s + (u.salary ?? 0), 0)
  const otherIncome = people.reduce((s, u) => s + otherIncomeIn(data, today, u.id), 0)
  const income = salaries + otherIncome
  const commitments = monthlyCommitments(data, today, onlyUserId).total
  const month = today.slice(0, 7)
  const spending = data.upiTransactions
    .filter((t) => t.date.startsWith(month) && everydaySpending(t) && (!onlyUserId || t.paidByUserId === onlyUserId))
    .reduce((s, t) => s + t.amount, 0)
  return { income, salaries, otherIncome, commitments, spending, left: income - commitments - spending, missingSalary: people.filter((u) => !u.salary).map((u) => u.id) }
}
