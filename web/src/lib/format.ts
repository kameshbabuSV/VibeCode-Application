import type {
  IncomeKind,
  DocumentKind,
  FuelType,
  SavingsGoalKind,
  BillCategory,
  BillingCycle,
  Frequency,
  MaintenanceType,
  PaymentMethod,
  SubscriptionCategory,
  VehicleDocumentType,
} from '../types'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const inrPrecise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })
const num = new Intl.NumberFormat('en-IN')

/** ₹1,00,000 style (Indian digit grouping). Shows paise only when present. */
export function money(amount: number): string {
  return Number.isInteger(amount) ? inr.format(amount) : inrPrecise.format(amount)
}

export const number = (n: number) => num.format(n)

export const billCategoryLabel: Record<BillCategory, string> = {
  housing: 'Housing',
  utilities: 'Utilities',
  mobile: 'Mobile',
  internet: 'Internet',
  loan: 'Loan / EMI',
  'credit-card': 'Credit card',
  insurance: 'Insurance',
  education: 'Education',
  other: 'Other',
}

export const subscriptionCategoryLabel: Record<SubscriptionCategory, string> = {
  entertainment: 'Entertainment',
  music: 'Music',
  shopping: 'Shopping',
  cloud: 'Cloud storage',
  software: 'Software',
  fitness: 'Fitness',
  news: 'News',
  other: 'Other',
}

export const frequencyLabel: Record<Frequency, string> = {
  'one-time': 'One-time',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  'half-yearly': 'Half-yearly',
  yearly: 'Yearly',
  custom: 'Custom',
}

export const cycleLabel: Record<BillingCycle, string> = {
  monthly: 'month',
  quarterly: 'quarter',
  'half-yearly': '6 months',
  yearly: 'year',
}

export const paymentMethodLabel: Record<PaymentMethod, string> = {
  upi: 'UPI',
  'bank-transfer': 'Bank transfer',
  card: 'Card',
  cash: 'Cash',
  'auto-debit': 'Auto-debit',
  other: 'Other',
}

export const maintenanceTypeLabel: Record<MaintenanceType, string> = {
  service: 'Periodic service',
  oil: 'Engine oil',
  tyres: 'Tyres',
  battery: 'Battery',
  brakes: 'Brakes',
  filters: 'Filters',
  repair: 'Repair',
  other: 'Other',
}

export const documentTypeLabel: Record<VehicleDocumentType, string> = {
  insurance: 'Insurance',
  puc: 'PUC',
  registration: 'Registration',
  licence: 'Driving licence',
  warranty: 'Warranty',
}

export const incomeKindLabel: Record<IncomeKind, string> = {
  bonus: 'Bonus or incentive',
  business: 'Business',
  freelance: 'Freelance or consulting',
  rental: 'Rent received',
  interest: 'Interest',
  dividend: 'Dividends',
  refund: 'Refund or cashback',
  gift: 'Gift',
  other: 'Other',
}

export const householdDocumentKindLabel: Record<DocumentKind, string> = {
  passport: 'Passport',
  'id-card': 'ID card',
  'health-insurance': 'Health insurance',
  'life-insurance': 'Life insurance',
  'home-insurance': 'Home insurance',
  warranty: 'Warranty',
  lease: 'Rental agreement',
  certificate: 'Certificate',
  other: 'Other',
}

export const fuelTypeLabel: Record<FuelType, string> = {
  petrol: 'Petrol',
  diesel: 'Diesel',
  cng: 'CNG',
  electric: 'Electric',
  hybrid: 'Hybrid',
}

export const savingsKindLabel: Record<SavingsGoalKind, string> = {
  sip: 'SIP (mutual fund)',
  emergency: 'Emergency fund',
  vehicle: 'Vehicle',
  house: 'House',
  vacation: 'Vacation',
  education: 'Education',
  gadget: 'Gadget',
  custom: 'Other',
}

/** Unit for a fuel log: kWh for electric vehicles, litres otherwise. */
export const fuelUnit = (fuel: FuelType) => (fuel === 'electric' ? 'kWh' : 'L')

export function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

/** A new record id. Records are created on a device and synced, so ids must not collide across devices. */
export function newId(prefix: string) {
  // getRandomValues works on plain-http pages too (randomUUID needs https/localhost).
  const bytes = crypto.getRandomValues(new Uint8Array(9))
  return `${prefix}_${Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14)}`
}
