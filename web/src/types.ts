// Domain types for the Life Maintenance UI.
// These mirror the conceptual data model in the product plan (section 12) so the
// mock store can later be replaced by calls to the ASP.NET Core API.
// Dates are ISO calendar dates ("YYYY-MM-DD"); amounts are rupees.

export type Id = string
export type ISODate = string

/**
 * A profile. One login account (email) can hold several profiles, e.g. you and
 * your partner; only the account owner signs in, members are profiles inside it.
 */
export interface User {
  id: Id
  name: string
  email: string
  color: string // avatar color class
  /** Emoji avatar; falls back to initials on `color` when absent. */
  avatar?: string
  /** Monthly take-home salary in the account currency. */
  salary?: number
  /** How a member relates to the account owner, e.g. "Spouse". */
  relationship?: string
}

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'SGD' | 'AUD' | 'CAD' | 'JPY'

/** The login account. Set up once, on first sign-in, by the Configure flow. */
export interface Account {
  email: string
  configured: boolean
  configuredOn?: ISODate
}

export type MemberRole = 'owner' | 'member'
/** Members are profiles on the login, so they're active as soon as they're added. */
export type MemberStatus = 'active'

export interface HouseholdMember {
  userId: Id
  role: MemberRole
  status: MemberStatus
  joinedOn?: ISODate
}

export type ContributionModel = 'assigned' | 'equal' | 'percentage' | 'fixed'

export interface Household {
  id: Id
  name: string
  members: HouseholdMember[]
  contributionModel: ContributionModel
}

/**
 * Ownership vs responsibility. Everything on a login belongs to the household
 * and is visible to every profile on it; there are no private records.
 * Owner = whose item it is; Responsible = who pays / handles it.
 */
export interface Ownership {
  createdByUserId: Id
  ownerUserId: Id
  responsibleUserId: Id
}

export type Frequency = 'one-time' | 'weekly' | 'monthly' | 'quarterly' | 'half-yearly' | 'yearly' | 'custom'

export interface Recurrence {
  frequency: Frequency
  /** First due date; for monthly-style rules, its day-of-month is the anchor. */
  startDate: ISODate
  /** Only for frequency "custom": repeat every N days. */
  intervalDays?: number
  endDate?: ISODate
}

export type BillCategory =
  | 'housing'
  | 'utilities'
  | 'mobile'
  | 'internet'
  | 'loan'
  | 'credit-card'
  | 'insurance'
  | 'education'
  | 'other'

export type PaymentMethod = 'upi' | 'bank-transfer' | 'card' | 'cash' | 'auto-debit' | 'other'
export type Priority = 'low' | 'normal' | 'high'
export type BillStatus = 'active' | 'paused' | 'archived'

export interface Bill extends Ownership {
  id: Id
  name: string
  category: BillCategory
  amountType: 'fixed' | 'variable'
  /** Fixed amount, or the expected amount for variable bills. */
  amount: number
  recurrence: Recurrence
  paymentMethod?: PaymentMethod
  reminderDaysBefore: number[]
  priority: Priority
  notes?: string
  status: BillStatus
  createdOn: ISODate
}

/** A single billing period of a bill. Exceptions apply to one occurrence only. */
export interface BillOccurrence {
  id: Id
  billId: Id
  dueDate: ISODate
  amountDue: number
  /** True when the amount is the variable bill's estimate rather than the actual bill. */
  estimated: boolean
  /** True when the amount or due date was changed for this occurrence only. */
  isException: boolean
}

export type BillingCycle = 'monthly' | 'quarterly' | 'half-yearly' | 'yearly'
export type SubscriptionStatus = 'active' | 'paused' | 'cancelled'
export type SubscriptionCategory =
  | 'entertainment'
  | 'music'
  | 'shopping'
  | 'cloud'
  | 'software'
  | 'fitness'
  | 'news'
  | 'other'

export interface PricePoint {
  effectiveOn: ISODate
  price: number
}

export interface Subscription extends Ownership {
  id: Id
  name: string
  category: SubscriptionCategory
  price: number
  billingCycle: BillingCycle
  nextRenewalDate: ISODate
  paymentMethod?: PaymentMethod
  autoRenew: 'yes' | 'no' | 'unknown'
  status: SubscriptionStatus
  trialEndsOn?: ISODate
  reminderDaysBefore: number[]
  priceHistory: PricePoint[]
  notes?: string
  createdOn: ISODate
}

/** A receipt file in private storage (uploaded through the API). */
export interface ReceiptFile {
  /** Storage path, "{accountId}/{yyyy-MM}/{id}.ext". */
  path: string
  fileName: string
  contentType: string
  size: number
}

/** Append-only payment event. Never edited in place. */
export interface Payment {
  id: Id
  itemKind: 'bill' | 'subscription'
  itemId: Id
  occurrenceId?: Id
  amount: number
  paidOn: ISODate
  method?: PaymentMethod
  paidByUserId: Id
  note?: string
  recordedAt: string
  /** Photo or PDF of the receipt, if one was attached. */
  receipt?: ReceiptFile
}

export type FuelType = 'petrol' | 'diesel' | 'cng' | 'electric' | 'hybrid'

export interface Vehicle extends Ownership {
  id: Id
  name: string
  type: 'car' | 'bike'
  registration: string
  makeModel: string
  purchaseDate: ISODate
  fuelType: FuelType
  odometer: number
}

export interface FuelLog {
  id: Id
  vehicleId: Id
  date: ISODate
  litres: number
  totalCost: number
  odometer: number
  station?: string
  fullTank: boolean
  /** Who paid for the fill. Older entries without it count for the vehicle's responsible person. */
  paidByUserId?: Id
}

export type MaintenanceType = 'service' | 'oil' | 'tyres' | 'battery' | 'brakes' | 'filters' | 'repair' | 'other'

export interface MaintenanceRecord {
  id: Id
  vehicleId: Id
  type: MaintenanceType
  title: string
  date: ISODate
  odometer: number
  cost: number
  serviceCentre?: string
  notes?: string
  nextDueDate?: ISODate
  nextDueOdometer?: number
  /** Who paid for the work. Older entries without it count for the vehicle's responsible person. */
  paidByUserId?: Id
}

export type VehicleDocumentType = 'insurance' | 'puc' | 'registration' | 'licence' | 'warranty'

export interface VehicleDocument {
  id: Id
  vehicleId: Id
  type: VehicleDocumentType
  label: string
  expiresOn: ISODate
  reference?: string
}

export type SavingsGoalStatus = 'active' | 'paused' | 'completed'

export type SavingsGoalKind = 'sip' | 'emergency' | 'vehicle' | 'house' | 'vacation' | 'education' | 'gadget' | 'custom'

export interface SavingsGoal extends Ownership {
  id: Id
  name: string
  kind: SavingsGoalKind
  /** 0 means no target (allowed for SIPs). */
  targetAmount: number
  plannedMonthly: number
  /** Day of month the planned contribution is due. */
  contributionDay: number
  targetDate?: ISODate
  status: SavingsGoalStatus
  createdOn: ISODate
  // ---- SIP (systematic investment plan) only. For a SIP, targetAmount may be 0 (no target),
  // plannedMonthly is the instalment and contributionDay the debit date. Status "completed" means stopped.
  autoDebit?: boolean
  folio?: string
  /** Latest market value the user entered; invested amount is the sum of instalments minus redemptions. */
  currentValue?: number
  valueUpdatedOn?: ISODate
}

export interface SavingsTransaction {
  id: Id
  goalId: Id
  type: 'contribution' | 'withdrawal'
  amount: number
  date: ISODate
  byUserId: Id
  note?: string
}

export interface CustomReminder {
  id: Id
  title: string
  date: ISODate
  notes?: string
  ownerUserId: Id
}

export type ReminderResolution = 'completed' | 'dismissed'

/** Dashboard focus: what I'm responsible for, or everything in the household. */
export type DashboardScope = 'mine' | 'all'

export interface Settings {
  /** Bills at or above this amount are highlighted on the dashboard (the plan's "X"). */
  importantThreshold: number
  importantWindowDays: number
  timelineDays: number
  defaultReminderDays: number[]
  channels: { inApp: boolean; email: boolean }
  emailDigest: 'off' | 'daily' | 'weekly'
  timezone: string
  currency: CurrencyCode
  dashboardScope?: DashboardScope
}

// ---- UPI payments (spec: "UPI Expense Tracker — Automatic Categorisation" v1.0) ----

export type UpiCategory =
  | 'food'
  | 'groceries'
  | 'pharmacy'
  | 'fuel'
  | 'shopping'
  | 'bills'
  | 'healthcare'
  | 'entertainment'
  | 'household'
  | 'personal'
  | 'transfers'
  | 'uncategorized'

/** Where a transaction's category came from. */
export type CategorySource = 'manual' | 'user-mapping' | 'default-rule' | 'unresolved'
/** Only confirmed (and included) rows count towards totals. */
export type ReviewStatus = 'needs-review' | 'confirmed' | 'excluded'

export interface UpiTransaction {
  id: Id
  /** Date of payment (time kept separately when the statement has it). */
  date: ISODate
  time?: string
  /** Original recipient / statement narration, never altered. */
  merchantRaw: string
  /** Cleaned merchant key used for matching. */
  merchantNormalised: string
  upiReference?: string
  accountLabel?: string
  amount: number
  direction: 'debit' | 'credit'
  category: UpiCategory
  categorySource: CategorySource
  /** Why this category was suggested, e.g. 'Keyword "SWIGGY"'. */
  categoryReason?: string
  reviewStatus: ReviewStatus
  importBatchId?: Id
  sourceType: 'csv' | 'pdf' | 'manual'
  /** The profile whose spending this is (defaults to whoever imported it). */
  paidByUserId: Id
  note?: string
  createdAt: string
}

/** A remembered merchant → category rule, shared by the household. */
export interface MerchantMapping {
  id: Id
  merchantKey: string
  category: UpiCategory
  isActive: boolean
  createdByUserId: Id
  createdAt: string
  updatedAt: string
}

export interface UpiImportBatch {
  id: Id
  fileName: string
  importedAt: string
  importedByUserId: Id
  rowCount: number
}

export interface AppData {
  version: number
  account: Account
  currentUserId: Id
  users: User[]
  household: Household | null
  bills: Bill[]
  occurrences: BillOccurrence[]
  subscriptions: Subscription[]
  payments: Payment[]
  vehicles: Vehicle[]
  fuelLogs: FuelLog[]
  maintenance: MaintenanceRecord[]
  vehicleDocuments: VehicleDocument[]
  savingsGoals: SavingsGoal[]
  savingsTransactions: SavingsTransaction[]
  customReminders: CustomReminder[]
  /** Completed / dismissed state for derived reminders, keyed by reminder id. */
  reminderResolutions: Record<Id, ReminderResolution>
  settings: Settings
  upiTransactions: UpiTransaction[]
  merchantMappings: MerchantMapping[]
  upiImports: UpiImportBatch[]
}
