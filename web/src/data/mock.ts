import { addDays, addMonths, startOfMonth } from '../lib/dates'
import { datesBetween } from '../lib/recurrence'
import type {
  AppData,
  Bill,
  BillCategory,
  BillOccurrence,
  BillStatus,
  BillingCycle,
  CustomReminder,
  Income,
  Frequency,
  FuelLog,
  ISODate,
  MaintenanceRecord,
  Payment,
  PaymentMethod,
  Priority,
  SavingsGoal,
  SavingsTransaction,
  Subscription,
  SubscriptionCategory,
  SubscriptionStatus,
  Vehicle,
  VehicleDocument,
  MerchantMapping,
  UpiTransaction,
} from '../types'
import { categorise, extractUpiReference, normaliseMerchant } from '../lib/upi'

export const DATA_VERSION = 9

/** Occurrences are materialised for this window around today. */
export const OCCURRENCE_WINDOW = { pastDays: 150, futureDays: 180 }

const HOUSEHOLD_ID = 'h_home'
const ME = 'u_kamesh'
const PARTNER = 'u_lekhaa'

/**
 * Builds a realistic demo dataset whose dates are relative to `today`, so the
 * dashboard always shows a mix of upcoming, due-today and overdue items.
 */
export function createMockData(today: ISODate): AppData {
  const d = (offset: number) => addDays(today, offset)
  const stamp = (iso: ISODate) => `${iso}T10:00:00.000Z`

  // ---------- Bills ----------
  interface BillSpec {
    id: string
    name: string
    category: BillCategory
    amount: number
    variable?: number[] // past actual amounts, most recent first
    frequency: Frequency
    intervalDays?: number
    offset: number // days from today of the "current" due date
    method?: PaymentMethod
    owner?: string
    responsible?: string
    priority?: Priority
    reminders?: number[]
    notes?: string
    status?: BillStatus
    /** How the most recent past occurrence was settled. */
    latest?: 'unpaid' | { partial: number }
    currentActual?: number
  }

  const specs: BillSpec[] = [
    { id: 'b_rent', name: 'House rent', category: 'housing', amount: 15000, frequency: 'monthly', offset: 5, method: 'bank-transfer', priority: 'high', reminders: [3, 1], notes: 'Transfer to landlord (Mr. Sharma) before the 5th.' },
    { id: 'b_elec', name: 'Electricity', category: 'utilities', amount: 2000, variable: [2140, 1975, 2210, 1840, 1690], frequency: 'monthly', offset: -3, method: 'upi', responsible: PARTNER, reminders: [3], latest: 'unpaid', notes: 'BESCOM account 7710-2234' },
    { id: 'b_net', name: 'Broadband', category: 'internet', amount: 999, frequency: 'monthly', offset: 12, method: 'auto-debit', reminders: [1] },
    { id: 'b_mobile', name: 'Mobile recharge', category: 'mobile', amount: 299, frequency: 'custom', intervalDays: 28, offset: 2, method: 'upi', reminders: [1] },
    { id: 'b_emi', name: 'Car loan EMI', category: 'loan', amount: 18500, frequency: 'monthly', offset: 9, method: 'auto-debit', priority: 'high', reminders: [3], notes: 'Auto-debit from salary account. Keep balance ready.' },
    { id: 'b_cc', name: 'Credit card bill', category: 'credit-card', amount: 24000, variable: [21430, 26810, 19950, 23120, 22300], frequency: 'monthly', offset: 15, method: 'bank-transfer', priority: 'high', reminders: [7, 3, 1] },
    { id: 'b_health', name: 'Health insurance premium', category: 'insurance', amount: 21600, frequency: 'yearly', offset: 24, method: 'card', priority: 'high', reminders: [30, 7], notes: 'Family floater policy — 2A + 1C.' },
    { id: 'b_school', name: 'School fees', category: 'education', amount: 32000, frequency: 'quarterly', offset: 40, method: 'bank-transfer', responsible: PARTNER, priority: 'high', reminders: [7] },
    { id: 'b_water', name: 'Water bill', category: 'utilities', amount: 600, frequency: 'quarterly', offset: -10, method: 'upi', responsible: PARTNER, reminders: [3], latest: { partial: 300 } },
    { id: 'b_help', name: 'Domestic help salary', category: 'other', amount: 6000, frequency: 'monthly', offset: 1, method: 'cash', owner: PARTNER, responsible: PARTNER, reminders: [1] },
    { id: 'b_gas', name: 'Gas cylinder refill', category: 'utilities', amount: 1100, frequency: 'one-time', offset: 6, method: 'upi', reminders: [1] },
    { id: 'b_ptax', name: 'Property tax 2026–27', category: 'housing', amount: 4800, frequency: 'one-time', offset: -40, method: 'card', priority: 'high', reminders: [7] },
    { id: 'b_gym', name: 'Gym locker', category: 'other', amount: 500, frequency: 'monthly', offset: 8, method: 'upi', status: 'paused', reminders: [1] },
    { id: 'b_pg', name: 'Old flat maintenance', category: 'housing', amount: 2500, frequency: 'monthly', offset: -70, method: 'upi', status: 'archived', reminders: [] },
    // Lekhaa's own loan: she owns it and pays it.
    { id: 'b_lekhaa_loan', name: 'Education loan EMI', category: 'loan', amount: 7200, frequency: 'monthly', offset: 7, method: 'auto-debit', owner: PARTNER, responsible: PARTNER, reminders: [3] },
  ]

  const bills: Bill[] = []
  const occurrences: BillOccurrence[] = []
  const payments: Payment[] = []

  for (const s of specs) {
    const owner = s.owner ?? ME
    const responsible = s.responsible ?? owner
    const current = d(s.offset)
    const startDate =
      s.frequency === 'one-time'
        ? current
        : s.frequency === 'custom'
          ? addDays(current, -(s.intervalDays ?? 30) * 5)
          : s.frequency === 'yearly'
            ? addMonths(current, -12)
            : s.frequency === 'quarterly'
              ? addMonths(current, -6)
              : addMonths(current, -4)

    const status = s.status ?? 'active'
    const bill: Bill = {
      id: s.id,
      name: s.name,
      category: s.category,
      amountType: s.variable ? 'variable' : 'fixed',
      amount: s.amount,
      recurrence: {
        frequency: s.frequency,
        startDate,
        intervalDays: s.intervalDays,
        endDate: status === 'archived' ? current : undefined,
      },
      paymentMethod: s.method,
      reminderDaysBefore: s.reminders ?? [3],
      priority: s.priority ?? 'normal',
      notes: s.notes,
      status,
      createdByUserId: owner,
      ownerUserId: owner,
      responsibleUserId: responsible,
      createdOn: startDate,
    }
    bills.push(bill)

    const to = status === 'active' ? d(OCCURRENCE_WINDOW.futureDays) : d(-1)
    const dates = datesBetween(bill.recurrence, d(-OCCURRENCE_WINDOW.pastDays), to)
    const past = dates.filter((x) => x < today).reverse() // most recent first

    for (const due of dates) {
      const pastIndex = past.indexOf(due)
      const isPast = pastIndex >= 0
      let amountDue = s.amount
      if (s.variable && isPast) amountDue = s.variable[pastIndex] ?? s.amount
      const occ: BillOccurrence = {
        id: `${s.id}_${due}`,
        billId: s.id,
        dueDate: due,
        amountDue,
        estimated: !!s.variable && !isPast,
        isException: false,
      }
      occurrences.push(occ)

      if (!isPast) continue
      const isLatest = pastIndex === 0
      if (isLatest && s.latest === 'unpaid') continue
      const amount = isLatest && s.latest && typeof s.latest === 'object' ? s.latest.partial : amountDue
      const paidOn = addDays(due, -((pastIndex % 3) + 1))
      payments.push({
        id: `p_${occ.id}`,
        itemKind: 'bill',
        itemId: s.id,
        occurrenceId: occ.id,
        amount,
        paidOn,
        method: s.method,
        paidByUserId: pastIndex % 4 === 3 && s.responsible === PARTNER ? ME : responsible,
        // Kamesh covering a bill Lekhaa is responsible for: she owes him (Settle up).
        onBehalfOfUserId: pastIndex % 4 === 3 && s.responsible === PARTNER ? PARTNER : undefined,
        note: amount < amountDue ? 'Paid half now, rest after meter re-check' : undefined,
        recordedAt: stamp(paidOn),
      })
    }
  }

  // ---------- Subscriptions ----------
  interface SubSpec {
    id: string
    name: string
    category: SubscriptionCategory
    price: number
    cycle: BillingCycle
    next: number
    method?: PaymentMethod
    autoRenew?: 'yes' | 'no' | 'unknown'
    owner?: string
    status?: SubscriptionStatus
    trial?: boolean
    reminders?: number[]
    oldPrice?: { price: number; daysAgo: number }
    notes?: string
  }

  const subSpecs: SubSpec[] = [
    { id: 's_netflix', name: 'Netflix', category: 'entertainment', price: 649, cycle: 'monthly', next: 9, method: 'card', reminders: [3], oldPrice: { price: 499, daysAgo: 130 } },
    { id: 's_spotify', name: 'Spotify Family', category: 'music', price: 179, cycle: 'monthly', next: 3, method: 'upi', owner: PARTNER, reminders: [1] },
    { id: 's_prime', name: 'Amazon Prime', category: 'shopping', price: 1499, cycle: 'yearly', next: 27, method: 'card', reminders: [7], oldPrice: { price: 1499, daysAgo: 0 } },
    { id: 's_yt', name: 'YouTube Premium', category: 'entertainment', price: 129, cycle: 'monthly', next: 4, method: 'card', trial: true, reminders: [2], notes: 'Free trial — cancel if not used.' },
    { id: 's_icloud', name: 'iCloud+ 200 GB', category: 'cloud', price: 219, cycle: 'monthly', next: 18, method: 'card', reminders: [1] },
    { id: 's_m365', name: 'Microsoft 365 Family', category: 'software', price: 6199, cycle: 'yearly', next: 61, method: 'card', reminders: [14, 3] },
    { id: 's_paper', name: 'Newspaper delivery', category: 'news', price: 450, cycle: 'monthly', next: 1, method: 'cash', autoRenew: 'unknown', owner: PARTNER, reminders: [1] },
    { id: 's_cult', name: 'cult.fit Elite', category: 'fitness', price: 4999, cycle: 'quarterly', next: 30, method: 'card', status: 'paused', reminders: [7] },
    { id: 's_hotstar', name: 'JioHotstar', category: 'entertainment', price: 899, cycle: 'quarterly', next: 45, method: 'upi', status: 'cancelled', autoRenew: 'no', reminders: [] },
    { id: 's_kindle', name: 'Kindle Unlimited', category: 'shopping', price: 169, cycle: 'monthly', next: 14, method: 'card', owner: PARTNER, reminders: [1] },
  ]

  const cycleMonths: Record<BillingCycle, number> = { monthly: 1, quarterly: 3, 'half-yearly': 6, yearly: 12 }
  const subscriptions: Subscription[] = subSpecs.map((s) => {
    const owner = s.owner ?? ME
    const next = d(s.next)
    const priceHistory = s.oldPrice && s.oldPrice.price !== s.price
      ? [
          { effectiveOn: addMonths(next, -cycleMonths[s.cycle] * 8), price: s.oldPrice.price },
          { effectiveOn: d(-s.oldPrice.daysAgo), price: s.price },
        ]
      : [{ effectiveOn: addMonths(next, -cycleMonths[s.cycle] * (s.trial ? 0 : 3)), price: s.price }]

    // Past renewal payments (not for trials).
    if (!s.trial && s.status !== 'cancelled') {
      const count = s.cycle === 'monthly' ? 4 : 1
      for (let k = 1; k <= count; k++) {
        const paidOn = addMonths(next, -cycleMonths[s.cycle] * k)
        if (paidOn >= today) continue
        const price = priceHistory.filter((p) => p.effectiveOn <= paidOn).at(-1)?.price ?? s.price
        payments.push({
          id: `p_${s.id}_${k}`,
          itemKind: 'subscription',
          itemId: s.id,
          amount: price,
          paidOn,
          method: s.method,
          paidByUserId: owner,
          recordedAt: stamp(paidOn),
        })
      }
    }

    return {
      id: s.id,
      name: s.name,
      category: s.category,
      price: s.price,
      billingCycle: s.cycle,
      nextRenewalDate: next,
      paymentMethod: s.method,
      autoRenew: s.autoRenew ?? 'yes',
      status: s.status ?? 'active',
      trialEndsOn: s.trial ? next : undefined,
      reminderDaysBefore: s.reminders ?? [3],
      priceHistory,
      notes: s.notes,
      createdByUserId: owner,
      ownerUserId: owner,
      responsibleUserId: owner,
      createdOn: priceHistory[0].effectiveOn,
    }
  })

  // ---------- Vehicles ----------
  const vehicles: Vehicle[] = [
    {
      id: 'v_car', name: 'Family car', type: 'car', registration: 'KA 05 MN 2341', makeModel: 'Hyundai Creta SX', purchaseDate: '2022-03-14', fuelType: 'petrol', odometer: 42180,
      createdByUserId: ME, ownerUserId: ME, responsibleUserId: ME,
    },
    {
      id: 'v_bike', name: 'Daily scooter', type: 'bike', registration: 'KA 05 JK 8810', makeModel: 'Honda Activa 6G', purchaseDate: '2021-08-02', fuelType: 'petrol', odometer: 18920,
      createdByUserId: ME, ownerUserId: ME, responsibleUserId: ME,
    },
  ]

  const fuel = (id: string, vehicleId: string, offset: number, litres: number, price: number, odometer: number, fullTank: boolean, station: string): FuelLog => ({
    id, vehicleId, date: d(offset), litres, totalCost: Math.round(litres * price), odometer, fullTank, station,
  })
  const fuelLogs: FuelLog[] = [
    fuel('f1', 'v_car', -86, 36, 102.9, 40210, true, 'HP — Koramangala'),
    fuel('f2', 'v_car', -64, 33.5, 103.4, 40680, true, 'IOCL — HSR Layout'),
    fuel('f3', 'v_car', -47, 20, 103.4, 41150, false, 'Shell — Sarjapur Rd'),
    fuel('f4', 'v_car', -33, 35, 103.9, 41420, true, 'HP — Koramangala'),
    fuel('f5', 'v_car', -14, 34, 104.2, 41890, true, 'IOCL — HSR Layout'),
    fuel('f6', 'v_car', -2, 15, 104.2, 42180, false, 'HP — Koramangala'),
    fuel('f7', 'v_bike', -52, 4.8, 103.4, 18380, true, 'IOCL — HSR Layout'),
    fuel('f8', 'v_bike', -35, 4.2, 103.9, 18560, true, 'HP — Koramangala'),
    fuel('f9', 'v_bike', -19, 4.5, 104.2, 18752, true, 'HP — Koramangala'),
    fuel('f10', 'v_bike', -4, 3.9, 104.2, 18920, true, 'Shell — Sarjapur Rd'),
  ]

  const maintenance: MaintenanceRecord[] = [
    { id: 'm1', vehicleId: 'v_car', type: 'service', title: '40,000 km periodic service', date: d(-150), odometer: 39880, cost: 6850, serviceCentre: 'Advaith Hyundai, Koramangala', notes: 'Oil, oil filter, air filter, brake check.', nextDueDate: d(30), nextDueOdometer: 49880 },
    { id: 'm2', vehicleId: 'v_car', type: 'tyres', title: 'Wheel alignment & rotation', date: d(-95), odometer: 40450, cost: 1200, serviceCentre: 'Apollo Tyres Zone' },
    { id: 'm3', vehicleId: 'v_car', type: 'battery', title: 'Battery replacement', date: d(-310), odometer: 35900, cost: 5400, serviceCentre: 'Amaron Care', notes: '48-month warranty.' },
    { id: 'm4', vehicleId: 'v_car', type: 'repair', title: 'Rear wiper motor', date: d(-21), odometer: 41960, cost: 1850, serviceCentre: 'Advaith Hyundai, Koramangala' },
    { id: 'm5', vehicleId: 'v_bike', type: 'service', title: 'Periodic service', date: d(-80), odometer: 18200, cost: 1450, serviceCentre: 'Honda Wing World', nextDueDate: d(12), nextDueOdometer: 21200 },
    { id: 'm6', vehicleId: 'v_bike', type: 'brakes', title: 'Brake shoe replacement', date: d(-80), odometer: 18200, cost: 650, serviceCentre: 'Honda Wing World' },
  ]

  const vehicleDocuments: VehicleDocument[] = [
    { id: 'vd1', vehicleId: 'v_car', type: 'insurance', label: 'Comprehensive insurance', expiresOn: d(34), reference: 'ICICI Lombard · 3001/MOT/88213' },
    { id: 'vd2', vehicleId: 'v_car', type: 'puc', label: 'Pollution under control', expiresOn: d(11), reference: 'PUC/KA05/552190' },
    { id: 'vd3', vehicleId: 'v_car', type: 'registration', label: 'Registration certificate', expiresOn: '2037-03-13' },
    { id: 'vd4', vehicleId: 'v_car', type: 'warranty', label: 'Extended warranty', expiresOn: d(210) },
    { id: 'vd5', vehicleId: 'v_car', type: 'licence', label: 'Driving licence (Kamesh)', expiresOn: d(400) },
    { id: 'vd6', vehicleId: 'v_bike', type: 'insurance', label: 'Third-party insurance', expiresOn: d(-4), reference: 'Acko · DBTW00918' },
    { id: 'vd7', vehicleId: 'v_bike', type: 'puc', label: 'Pollution under control', expiresOn: d(95) },
  ]

  // ---------- Savings ----------
  const month = (k: number, day: number) => addDays(startOfMonth(addMonths(startOfMonth(today), k)), day - 1)
  const savingsGoals: SavingsGoal[] = [
    { id: 'g_emergency', name: 'Household emergency fund', kind: 'emergency', targetAmount: 300000, plannedMonthly: 15000, contributionDay: 10, targetDate: addMonths(today, 8), status: 'active', createdOn: month(-8, 1), createdByUserId: ME, ownerUserId: ME, responsibleUserId: ME },
    { id: 'g_car', name: 'Car down payment', kind: 'vehicle', targetAmount: 300000, plannedMonthly: 20000, contributionDay: 15, targetDate: addMonths(today, 6), status: 'active', createdOn: month(-5, 1), createdByUserId: ME, ownerUserId: ME, responsibleUserId: ME },
    { id: 'g_goa', name: 'Goa trip', kind: 'vacation', targetAmount: 60000, plannedMonthly: 6000, contributionDay: 25, targetDate: addMonths(today, 3), status: 'active', createdOn: month(-6, 1), createdByUserId: PARTNER, ownerUserId: PARTNER, responsibleUserId: PARTNER },
    { id: 'g_laptop', name: 'New laptop', kind: 'gadget', targetAmount: 90000, plannedMonthly: 15000, contributionDay: 5, targetDate: month(-1, 28), status: 'completed', createdOn: month(-7, 1), createdByUserId: ME, ownerUserId: ME, responsibleUserId: ME },
    { id: 'g_sip_nifty', name: 'Nifty 50 Index Fund', kind: 'sip', targetAmount: 0, plannedMonthly: 5000, contributionDay: 7, status: 'active', createdOn: month(-10, 7), createdByUserId: ME, ownerUserId: ME, responsibleUserId: ME, autoDebit: true, folio: '91022334/45', currentValue: 53900, valueUpdatedOn: month(-1, 28) },
    { id: 'g_sip_elss', name: 'ELSS Tax Saver', kind: 'sip', targetAmount: 150000, plannedMonthly: 12500, contributionDay: 12, status: 'active', createdOn: month(-6, 12), createdByUserId: PARTNER, ownerUserId: PARTNER, responsibleUserId: PARTNER, autoDebit: true },
    { id: 'g_lekhaa_course', name: 'Design course', kind: 'education', targetAmount: 45000, plannedMonthly: 5000, contributionDay: 20, status: 'active', createdOn: month(-3, 1), createdByUserId: PARTNER, ownerUserId: PARTNER, responsibleUserId: PARTNER },
  ]

  let tx = 0
  const t = (goalId: string, date: ISODate, amount: number, byUserId: string, type: SavingsTransaction['type'] = 'contribution', note?: string): SavingsTransaction => ({
    id: `t${++tx}`, goalId, date, amount, byUserId, type, note,
  })
  const savingsTransactions: SavingsTransaction[] = [
    t('g_emergency', month(-8, 2), 130000, ME, 'contribution', 'Opening balance — FD + savings'),
    t('g_emergency', month(-4, 10), 15000, ME),
    t('g_emergency', month(-3, 10), 15000, PARTNER),
    t('g_emergency', month(-2, 11), 15000, ME),
    t('g_emergency', month(-2, 26), 5000, ME, 'withdrawal', 'Hospital co-pay'),
    t('g_emergency', month(-1, 10), 15000, PARTNER),
    t('g_car', month(-5, 3), 40000, ME, 'contribution', 'Bonus'),
    t('g_car', month(-3, 15), 20000, ME),
    t('g_car', month(-2, 15), 20000, ME),
    t('g_car', month(-1, 16), 20000, ME),
    t('g_goa', month(-6, 25), 12000, PARTNER),
    t('g_goa', month(-5, 25), 6000, PARTNER),
    t('g_goa', month(-4, 25), 6000, ME),
    t('g_goa', month(-3, 25), 6000, PARTNER),
    t('g_goa', month(-2, 25), 6000, PARTNER),
    t('g_goa', month(-1, 25), 6000, ME),
    t('g_laptop', month(-7, 5), 30000, ME),
    t('g_laptop', month(-5, 5), 30000, ME),
    t('g_laptop', month(-2, 5), 30000, ME),
    t('g_lekhaa_course', month(-2, 20), 10000, PARTNER),
    // SIP instalments (auto-debited)
    ...Array.from({ length: 10 }, (_, i) => t('g_sip_nifty', month(i - 10, 7), 5000, ME)),
    ...Array.from({ length: 6 }, (_, i) => t('g_sip_elss', month(i - 6, 12), 12500, PARTNER)),
  ]
  // Emergency fund: this month's contribution already made (day 10).
  if (today >= month(0, 10)) savingsTransactions.push(t('g_emergency', month(0, 10), 15000, ME))
  if (today >= month(0, 7)) savingsTransactions.push(t('g_sip_nifty', month(0, 7), 5000, ME))
  if (today >= month(0, 12)) savingsTransactions.push(t('g_sip_elss', month(0, 12), 12500, PARTNER))

  // Loan, card and UPI details for a few bills.
  for (const b of bills) {
    if (b.id === 'b_emi') b.loan = { principal: 800000, annualRate: 9, tenureMonths: 60, paidBefore: 14, lender: 'HDFC Bank' }
    if (b.id === 'b_cc') b.card = { issuer: 'ICICI', last4: '4321', creditLimit: 200000 }
    if (b.id === 'b_rent') b.payeeUpiId = 'sharma.landlord@okhdfc'
  }

  // ---------- Custom reminders ----------
  const customReminders: CustomReminder[] = [
    { id: 'c1', title: 'Call landlord about lease renewal', date: d(0), ownerUserId: ME },
    { id: 'c2', title: 'Book AC servicing before summer', date: d(7), ownerUserId: ME },
    { id: 'c3', title: 'Renew passport (Kamesh)', date: d(45), ownerUserId: ME, notes: 'Expires in 5 months — start the Tatkaal checklist.' },
    { id: 'c4', title: 'Submit tax-saving proofs to HR', date: d(-2), ownerUserId: ME },
  ]

  const incomes: Income[] = [
    { id: 'i_rent', source: 'Rent from the Anna Nagar flat', kind: 'rental', amount: 18000, receivedOn: month(-6, 5), receivedByUserId: ME, repeatsMonthly: true, ownerUserId: ME, createdOn: month(-6, 5) },
    { id: 'i_logo', source: 'Logo design for a café', kind: 'freelance', amount: 15000, receivedOn: month(0, 1), receivedByUserId: PARTNER, repeatsMonthly: false, ownerUserId: PARTNER, createdOn: month(0, 1) },
    { id: 'i_fd', source: 'FD interest', kind: 'interest', amount: 4200, receivedOn: month(-1, 15), receivedByUserId: ME, repeatsMonthly: false, ownerUserId: ME, createdOn: month(-1, 15) },
  ]

  return {
    version: DATA_VERSION,
    account: { email: 'kamesh@example.com', configured: true, configuredOn: month(-8, 1) },
    currentUserId: ME,
    users: [
      { id: ME, name: 'Kamesh', email: 'kamesh@example.com', color: 'bg-sky-600', salary: 120000 },
      { id: PARTNER, name: 'Lekhaa', email: 'lekhaa@example.com', color: 'bg-rose-500', salary: 95000, relationship: 'Spouse' },
    ],
    household: {
      id: HOUSEHOLD_ID,
      name: 'Our household',
      contributionModel: 'assigned',
      members: [
        { userId: ME, role: 'owner', status: 'active', joinedOn: month(-8, 1) },
        { userId: PARTNER, role: 'member', status: 'active', joinedOn: month(-8, 3) },
      ],
    },
    bills,
    occurrences,
    subscriptions,
    payments,
    vehicles,
    fuelLogs,
    maintenance,
    vehicleDocuments,
    savingsGoals,
    savingsTransactions,
    customReminders,
    incomes,
    reminderResolutions: {},
    ...demoUpi(today),
    budgets: [
      { id: 'bg_food', category: 'food', monthlyLimit: 6000, createdByUserId: ME, updatedAt: stamp(today) },
      { id: 'bg_groceries', category: 'groceries', monthlyLimit: 9000, createdByUserId: ME, updatedAt: stamp(today) },
      { id: 'bg_all', monthlyLimit: 35000, createdByUserId: ME, updatedAt: stamp(today) },
    ],
    settleEntries: [
      { id: 'se_bus', kind: 'expense', title: 'Bus tickets to Mysuru', amount: 1240, date: d(-12), paidByUserId: PARTNER, forUserId: ME, method: 'upi', createdByUserId: PARTNER, createdAt: stamp(d(-12)) },
      { id: 'se_groceries', kind: 'expense', title: 'Groceries for the party', amount: 2860, date: d(-6), paidByUserId: ME, forUserId: PARTNER, method: 'card', createdByUserId: ME, createdAt: stamp(d(-6)) },
      { id: 'se_back', kind: 'settlement', amount: 1000, date: d(-3), paidByUserId: PARTNER, forUserId: ME, method: 'upi', createdByUserId: PARTNER, createdAt: stamp(d(-3)) },
    ],
    documents: [
      { id: 'doc_pp_k', title: 'Passport — Kamesh', kind: 'passport', number: 'Z1234567', holderUserId: ME, expiresOn: d(160), reminderDaysBefore: [180, 30], ownerUserId: ME, createdOn: d(-200) },
      { id: 'doc_health', title: 'Family health insurance', kind: 'health-insurance', number: 'HLT/2025/88231', expiresOn: d(24), reminderDaysBefore: [30, 7], ownerUserId: ME, createdOn: d(-340), notes: 'Star Health · ₹10L floater' },
      { id: 'doc_tv', title: 'TV warranty', kind: 'warranty', expiresOn: d(410), reminderDaysBefore: [30], ownerUserId: PARTNER, createdOn: d(-320) },
      { id: 'doc_lease', title: 'House rental agreement', kind: 'lease', issuedOn: d(-300), expiresOn: d(65), reminderDaysBefore: [60, 30], ownerUserId: ME, createdOn: d(-300) },
    ],
    settings: {
      importantThreshold: 1000,
      importantWindowDays: 30,
      timelineDays: 30,
      defaultReminderDays: [3],
      channels: { inApp: true, email: true },
      emailDigest: 'daily',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    },
  }
}

/** A brand-new account: no profiles or records yet. The Configure flow fills in the rest. */
export function createEmptyData(email: string): AppData {
  return {
    version: DATA_VERSION,
    account: { email, configured: false },
    currentUserId: '',
    users: [],
    household: null,
    bills: [],
    occurrences: [],
    subscriptions: [],
    payments: [],
    vehicles: [],
    fuelLogs: [],
    maintenance: [],
    vehicleDocuments: [],
    savingsGoals: [],
    savingsTransactions: [],
    customReminders: [],
    incomes: [],
    reminderResolutions: {},
    upiTransactions: [],
    merchantMappings: [],
    upiImports: [],
    budgets: [],
    documents: [],
    settleEntries: [],
    settings: {
      importantThreshold: 1000,
      importantWindowDays: 30,
      timelineDays: 30,
      defaultReminderDays: [3],
      channels: { inApp: true, email: true },
      emailDigest: 'daily',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    },
  }
}

/** Demo UPI payments, categorised by the real categoriser so the demo shows each layer. */
function demoUpi(today: ISODate): Pick<AppData, 'upiTransactions' | 'merchantMappings' | 'upiImports'> {
  const stamp = `${today}T09:00:00.000Z`
  const merchantMappings: MerchantMapping[] = [
    { id: 'mm_lakshmi', merchantKey: 'SRI LAKSHMI STORES', category: 'groceries', isActive: true, createdByUserId: ME, createdAt: stamp, updatedAt: stamp },
  ]
  const rows: [number, string, number, 'debit' | 'credit', string?][] = [
    [0, 'UPI/DR/635012345601/SWIGGY/ICIC/swiggy@icici/Order', 486, 'debit'],
    [-1, 'UPI/DR/635012345602/SRI LAKSHMI STORES/YESB/lakshmi@ybl/Payment', 1240, 'debit'],
    [-2, 'UPI/DR/635012345603/APOLLO PHARMACY/HDFC/apollo@hdfcbank', 712, 'debit', 'confirmed'],
    [-3, 'UPI/DR/635012345604/INDIAN OIL/SBIN/iocl.fuel@sbi', 2000, 'debit', 'confirmed'],
    [-4, 'UPI/DR/635012345605/AMAZON PAY/UTIB/amazon@apl', 1899, 'debit'],
    [-5, 'UPI/DR/635012345606/RAJU TEA STALL/PYTM/raju@paytm', 60, 'debit'],
    [-6, 'UPI/CR/635012345607/LEKHAA/SBIN/lekhaa@oksbi', 1500, 'credit'],
    [-8, 'UPI/DR/635012345608/DMART/HDFC/dmart@hdfcbank', 3420, 'debit', 'confirmed'],
    [-10, 'UPI/DR/635012345609/ZOMATO/ICIC/zomato@icici', 640, 'debit', 'confirmed'],
    [-12, 'UPI/DR/635012345610/BOOKMYSHOW/HDFC/bms@hdfcbank', 900, 'debit', 'confirmed'],
    // Paid the (overdue) electricity bill from a UPI app: suggested as a match.
    [-1, 'UPI/DR/635012345611/BESCOM/SBIN/bescom@sbi/Electricity', 2140, 'debit'],
  ]
  const upiTransactions: UpiTransaction[] = rows.map(([offset, raw, amount, direction, status], i) => {
    const merchantNormalised = normaliseMerchant(raw)
    const s = categorise({ merchantNormalised, merchantRaw: raw, direction }, merchantMappings)
    return {
      id: `ut_demo_${i}`,
      date: addDays(today, offset),
      merchantRaw: raw,
      merchantNormalised,
      upiReference: extractUpiReference(raw),
      amount,
      direction,
      category: s.category,
      categorySource: s.source,
      categoryReason: s.reason,
      reviewStatus: (status as UpiTransaction['reviewStatus'] | undefined) ?? s.reviewStatus,
      importBatchId: 'ub_demo',
      sourceType: 'csv',
      paidByUserId: i % 3 === 2 ? PARTNER : ME,
      createdAt: stamp,
    }
  })
  return {
    upiTransactions,
    merchantMappings,
    upiImports: [{ id: 'ub_demo', fileName: 'demo-statement.csv', importedAt: stamp, importedByUserId: ME, rowCount: rows.length }],
  }
}
