import type { Bill, LoanDetails } from '../types'

// Loan arithmetic for EMI bills (reducing balance, monthly instalments).

/** The monthly instalment for a loan. */
export function emiFor(principal: number, annualRate: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0
  const i = annualRate / 12 / 100
  if (i === 0) return principal / months
  const f = Math.pow(1 + i, months)
  return (principal * i * f) / (f - 1)
}

/** Principal still owed after `paid` instalments of `emi`. */
export function outstandingAfter(loan: LoanDetails, emi: number, paid: number): number {
  const i = loan.annualRate / 12 / 100
  const k = Math.min(paid, loan.tenureMonths)
  if (k >= loan.tenureMonths) return 0
  const left = i === 0 ? loan.principal - emi * k : loan.principal * Math.pow(1 + i, k) - (emi * (Math.pow(1 + i, k) - 1)) / i
  return Math.max(0, left)
}

export interface LoanStatus {
  emi: number
  /** Instalments paid: before the app plus those recorded here (one per billing period). */
  paid: number
  left: number
  outstanding: number
  /** Share of the principal repaid, 0–100. */
  percent: number
  totalInterest: number
  interestPaid: number
}

/** Where an EMI bill stands. `paidHere` is the number of fully paid periods recorded in the app. */
export function loanStatus(bill: Bill, paidHere: number): LoanStatus | null {
  const loan = bill.loan
  if (!loan || loan.principal <= 0 || loan.tenureMonths <= 0) return null
  const emi = bill.amount > 0 ? bill.amount : emiFor(loan.principal, loan.annualRate, loan.tenureMonths)
  const paid = Math.min(loan.paidBefore + paidHere, loan.tenureMonths)
  const outstanding = outstandingAfter(loan, emi, paid)
  const totalInterest = Math.max(0, emi * loan.tenureMonths - loan.principal)
  const interestPaid = Math.max(0, emi * paid - (loan.principal - outstanding))
  return {
    emi,
    paid,
    left: loan.tenureMonths - paid,
    outstanding,
    percent: Math.min(100, ((loan.principal - outstanding) / loan.principal) * 100),
    totalInterest,
    interestPaid,
  }
}
