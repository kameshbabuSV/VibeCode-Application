import type { CategorySource, ISODate, MerchantMapping, ReviewStatus, UpiCategory, UpiTransaction } from '../types'
import { addDays, endOfMonth, parseISO, startOfMonth } from './dates'

// UPI expense tracking — automatic categorisation.
// The categoriser is a pure function (no parsing, no storage), so the same logic serves
// manual entries and statements from any bank or UPI app, and can move to the API later.

export const upiCategories: { value: UpiCategory; label: string; color: string }[] = [
  { value: 'food', label: 'Food & Dining', color: 'bg-orange-500' },
  { value: 'groceries', label: 'Groceries', color: 'bg-emerald-500' },
  { value: 'pharmacy', label: 'Medical / Pharmacy', color: 'bg-rose-500' },
  { value: 'fuel', label: 'Fuel / Transport', color: 'bg-amber-500' },
  { value: 'shopping', label: 'Shopping', color: 'bg-violet-500' },
  { value: 'bills', label: 'Bills & Utilities', color: 'bg-sky-500' },
  { value: 'healthcare', label: 'Healthcare', color: 'bg-pink-500' },
  { value: 'entertainment', label: 'Entertainment', color: 'bg-fuchsia-500' },
  { value: 'household', label: 'Household', color: 'bg-teal-500' },
  { value: 'personal', label: 'Personal', color: 'bg-indigo-500' },
  { value: 'sip', label: 'SIP / Investments', color: 'bg-lime-600' },
  { value: 'transfers', label: 'Transfers / Excluded', color: 'bg-slate-400' },
  { value: 'uncategorized', label: 'Uncategorized', color: 'bg-slate-300' },
]

export const upiCategoryLabel = Object.fromEntries(upiCategories.map((c) => [c.value, c.label])) as Record<UpiCategory, string>
export const upiCategoryColor = Object.fromEntries(upiCategories.map((c) => [c.value, c.color])) as Record<UpiCategory, string>

export const categorySourceLabel: Record<CategorySource, string> = {
  manual: 'Chosen by you',
  'user-mapping': 'Your rule',
  'default-rule': 'Known merchant',
  unresolved: 'Unresolved',
}

export const reviewStatusLabel: Record<ReviewStatus, string> = {
  'needs-review': 'Needs review',
  confirmed: 'Confirmed',
  excluded: 'Excluded',
}

/**
 * Built-in keyword rules. A merchant name is a clue, not proof of what was bought,
 * so only merchants that sell essentially one kind of thing are listed.
 */
const defaultRules: { category: UpiCategory; keywords: string[] }[] = [
  { category: 'pharmacy', keywords: ['APOLLO PHARMACY', 'MEDPLUS', 'NETMEDS', 'PHARMEASY', 'TATA 1MG', '1MG', 'WELLNESS FOREVER', 'PHARMACY', 'MEDICALS', 'CHEMIST'] },
  { category: 'groceries', keywords: ['RELIANCE SMART', 'DMART', 'AVENUE SUPERMARTS', 'MORE RETAIL', 'SPENCERS', 'NATURES BASKET', 'BIGBASKET', 'BLINKIT', 'ZEPTO', 'INSTAMART', 'SUPERMARKET', 'SUPERMARKETS', 'SUPER MARKET', 'SUPER MARKETS', 'PROVISION', 'PROVISIONS', 'FRUITS', 'VEGETABLES', 'CHICKEN', 'MUTTON', 'MEAT', 'FISH', 'DAIRY', 'MILK'] },
  { category: 'fuel', keywords: ['INDIAN OIL', 'IOCL', 'HPCL', 'HINDUSTAN PETROLEUM', 'BPCL', 'BHARAT PETROLEUM', 'SHELL', 'NAYARA', 'PETROL', 'FUELS', 'UBER', 'OLA', 'RAPIDO', 'IRCTC', 'INDIAN RAILWAYS', 'METRO', 'FASTAG', 'REDBUS', 'MMT BUS', 'SERVICE STATION'] },
  { category: 'food', keywords: ['SWIGGY', 'ZOMATO', 'DOMINOS', 'MCDONALDS', 'KFC', 'PIZZA HUT', 'STARBUCKS', 'BURGER KING', 'HALDIRAM', 'RESTAURANT', 'CAFE', 'BAKERY', 'HOTEL', 'BUNDL TECHNOLOGIES', 'SWEETS', 'CAKE', 'BIRYANI', 'CHAAT', 'WAFFLES', 'JUICE', 'TEA', 'COFFEE', 'MESS', 'BHAVAN'] },
  { category: 'bills', keywords: ['ELECTRICITY', 'BESCOM', 'TNEB', 'TANGEDCO', 'MSEDCL', 'BSES', 'TATA POWER', 'ADANI ELECTRICITY', 'WATER BOARD', 'AIRTEL', 'JIO', 'VODAFONE', 'BSNL', 'ACT FIBERNET', 'ATRIA CONVERGENCE', 'BROADBAND', 'LIC', 'INSURANCE', 'POLICYBAZAAR', 'GAS', 'INDANE', 'BHARATGAS', 'HP GAS', 'DTH', 'TATA PLAY'] },
  { category: 'entertainment', keywords: ['BOOKMYSHOW', 'PVR', 'INOX', 'NETFLIX', 'SPOTIFY', 'HOTSTAR', 'DISNEY', 'THEATRE', 'CINEMAS'] },
  { category: 'personal', keywords: ['SALON', 'HAIRDRESSING', 'PARLOUR', 'SPA', 'GROOMING'] },
  { category: 'shopping', keywords: ['TRENDS', 'JEWELLERS', 'JEWELLERY', 'TEXTILES', 'SILKS', 'FOOTWEAR', 'LIFESTYLE', 'MAX FASHION', 'DECATHLON'] },
  { category: 'healthcare', keywords: ['HOSPITAL', 'CLINIC', 'DIAGNOSTIC', 'LAB', 'DENTAL', 'PRACTO'] },
]

/** Merchants that sell almost anything: never guess, always ask. */
const ambiguousMerchants = ['AMAZON', 'FLIPKART', 'PAYTM', 'MEESHO', 'JIOMART', 'TATA CLIQ', 'SNAPDEAL', 'GOOGLE PAY', 'PHONEPE']

/** Narrations that look like moving your own money, not spending it. */
/** Investment platforms and SIP mandates (checked before the everyday rules). */
const sipKeywords = ['SIP', 'MUTUAL FUND', 'MUTUAL FUNDS', 'MF', 'GROWW', 'ZERODHA', 'COIN BY ZERODHA', 'KUVERA', 'PAYTM MONEY', 'UPSTOX', 'ICCL', 'INDIAN CLEARING', 'BSE STAR', 'ET MONEY', 'SCRIPBOX', 'NPS', 'PPF']

const selfTransferHints = ['SELF', 'OWN ACCOUNT', 'OWN A C', 'TRANSFER TO SELF', 'SWEEP', 'FD BOOKING', 'CREDIT CARD BILL', 'CC PAYMENT']

// ------------------------------------------------------------------ normalisation

const bankCodes = /^(YESB|HDFC|ICIC|SBIN|UTIB|KKBK|PUNB|BARB|CNRB|IDIB|UBIN|AIRP|PYTM|IDFB|INDB|FDRL|AUBL|RATN|CIUB|KVBL|TMBL)[0-9A-Z]*$/
const noiseWords = new Set(['UPI', 'DR', 'CR', 'P2M', 'P2A', 'PAY', 'PAID', 'PAYMENT', 'SENT', 'TO', 'FROM', 'VIA', 'NA', 'NULL', 'COLLECT', 'REQUEST', 'PVT', 'PRIVATE', 'LTD', 'LIMITED', 'LLP', 'INDIA', 'THE', 'M S', 'MS'])

/** First 12-digit number in the text: the UPI reference (RRN) most banks print. */
export function extractUpiReference(text: string): string | undefined {
  return text.match(/(?<!\d)\d{12}(?!\d)/)?.[0]
}

/**
 * Turns a narration like "UPI/DR/412345678901/SRI LAKSHMI STORES/YESB/lakshmi@ybl/Payment"
 * into a stable merchant key, "SRI LAKSHMI STORES". The original text is kept separately.
 */
export function normaliseMerchant(raw: string): string {
  let text = raw.toUpperCase()
  // Split structured narrations and keep the most name-like segment.
  // Most banks separate fields with '/', some with '|' or ("UPI-NAME-vpa-IFSC-ref") '-'.
  const parts = text.split(/^UPI-/.test(text) ? /[-/|]/ : /[/|]/).map((p) => p.trim()).filter(Boolean)
  if (parts.length > 1) {
    const candidates = parts.filter((p) => !/^\d+$/.test(p) && !bankCodes.test(p.replace(/\s/g, '')) && !noiseWords.has(p) )
    const named = candidates.filter((p) => !p.includes('@'))
    text = (named.sort((a, b) => letters(b) - letters(a))[0] ?? candidates[0] ?? text).trim()
  }
  // A bare VPA ("dmart.store@ybl") → its handle part.
  if (/^[\w.-]+@[\w.-]+$/.test(text)) text = text.split('@')[0].replace(/[._-]+/g, ' ')
  text = text
    .replace(/@[\w.-]+/g, ' ') // stray VPAs
    .replace(/[^A-Z0-9& ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !noiseWords.has(w) && !/^\d+$/.test(w))
    .join(' ')
    .trim()
  return text || raw.trim().toUpperCase()
}

const letters = (s: string) => (s.match(/[A-Z]/g) ?? []).length

// ------------------------------------------------------------------ categorisation

export interface Suggestion {
  category: UpiCategory
  source: CategorySource
  reason: string
  reviewStatus: ReviewStatus
}

/** Whole-word (or whole-phrase) match, so "OLA" doesn't match "COLA". */
function hasKeyword(merchant: string, keyword: string): boolean {
  return new RegExp(`(^|[^A-Z0-9])${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z0-9]|$)`).test(merchant)
}

/**
 * The three layers: 1) the household's remembered rules, 2) built-in keyword rules,
 * 3) otherwise ask the user. Credits and self-transfers never count as spending by default.
 */
export function categorise(input: { merchantNormalised: string; merchantRaw: string; direction: 'debit' | 'credit' }, mappings: MerchantMapping[]): Suggestion {
  const merchant = input.merchantNormalised
  const raw = input.merchantRaw.toUpperCase()

  if (input.direction === 'credit')
    return { category: 'transfers', source: 'default-rule', reason: 'Money received — not an expense', reviewStatus: 'excluded' }

  // 1. A rule the household confirmed always wins.
  const mapping = mappings.find((m) => m.isActive && m.merchantKey === merchant)
  if (mapping) return { category: mapping.category, source: 'user-mapping', reason: `Your rule for "${mapping.merchantKey}"`, reviewStatus: 'confirmed' }

  const selfHint = selfTransferHints.find((k) => hasKeyword(raw, k) || hasKeyword(merchant, k))
  if (selfHint)
    return { category: 'transfers', source: 'default-rule', reason: `Looks like a transfer ("${selfHint}") — check before counting`, reviewStatus: 'needs-review' }

  // SIPs and other investments: money set aside, not spent.
  const sip = sipKeywords.find((k) => hasKeyword(raw, k) || hasKeyword(merchant, k))
  if (sip) return { category: 'sip', source: 'default-rule', reason: `Looks like an investment ("${sip}")`, reviewStatus: 'needs-review' }

  // 2. Merchants that sell everything: don't guess.
  const ambiguous = ambiguousMerchants.find((k) => hasKeyword(merchant, k))
  if (ambiguous)
    return { category: 'uncategorized', source: 'unresolved', reason: `${titleCase(ambiguous)} sells many kinds of things — choose a category`, reviewStatus: 'needs-review' }

  for (const rule of defaultRules) {
    const keyword = rule.keywords.find((k) => hasKeyword(merchant, k))
    // Known-merchant suggestions are still shown for review before they count.
    if (keyword) return { category: rule.category, source: 'default-rule', reason: `Keyword "${keyword}"`, reviewStatus: 'needs-review' }
  }

  // 3. Unknown merchant.
  return { category: 'uncategorized', source: 'unresolved', reason: 'Unknown merchant', reviewStatus: 'needs-review' }
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())

// ------------------------------------------------------------------ CSV statements

/** RFC 4180-style CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') (field += '"'), i++
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') row.push(field), (field = '')
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      if (row.some((f) => f.trim())) rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  row.push(field)
  if (row.some((f) => f.trim())) rows.push(row)
  return rows
}

type Column = 'date' | 'time' | 'narration' | 'amount' | 'debit' | 'credit' | 'direction' | 'reference' | 'account'

const columnPatterns: [Column, RegExp][] = [
  ['date', /^(txn |transaction |value )?date|date$/],
  ['time', /^(txn |transaction )?time$/],
  ['narration', /narration|description|particular|remark|details|merchant|payee|paid to|recipient|beneficiary|^to$|name/],
  ['debit', /debit|withdraw|dr amount|paid out|^dr$/],
  ['credit', /credit|deposit|cr amount|received|^cr$/],
  ['amount', /amount|amt|value \(|^inr$|^rs/],
  ['direction', /type|dr ?\/ ?cr|cr ?\/ ?dr|direction/],
  ['reference', /utr|rrn|ref|transaction id|txn id|upi id/],
  ['account', /account|a\/c|bank/],
]

/** Finds the header row (banks often put a few lines of account info above it) and maps columns. */
function detectColumns(rows: string[][]): { headerIndex: number; map: Partial<Record<Column, number>> } | null {
  for (let h = 0; h < Math.min(rows.length, 25); h++) {
    const map: Partial<Record<Column, number>> = {}
    rows[h].forEach((cell, i) => {
      const name = cell.trim().toLowerCase().replace(/\s+/g, ' ')
      if (!name || name.length > 40) return
      for (const [col, re] of columnPatterns) {
        if (map[col] === undefined && re.test(name)) {
          map[col] = i
          break
        }
      }
    })
    if (map.date !== undefined && map.narration !== undefined && (map.amount !== undefined || map.debit !== undefined)) return { headerIndex: h, map }
  }
  return null
}

const months: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

/** Indian statements write day first: 05/01/2026, 05-01-26, 5 Jan 2026, 2026-01-05. */
export function parseStatementDate(text: string): { date: ISODate; time?: string } | null {
  const t = text.trim()
  const time = t.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i)
  let hhmm: string | undefined
  if (time) {
    let h = Number(time[1])
    if (time[3]) h = (h % 12) + (/pm/i.test(time[3]) ? 12 : 0)
    hhmm = `${String(h).padStart(2, '0')}:${time[2]}`
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  const year = (y: number) => (y < 100 ? 2000 + y : y)
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]), hhmm)
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/)
  if (m) return valid(year(Number(m[3])), Number(m[2]), Number(m[1]), hhmm)
  m = t.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s,-]+(\d{2,4})/)
  if (m && months[m[2].toLowerCase()]) return valid(year(Number(m[3])), months[m[2].toLowerCase()], Number(m[1]), hhmm)
  m = t.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/)
  if (m && months[m[1].toLowerCase()]) return valid(Number(m[3]), months[m[1].toLowerCase()], Number(m[2]), hhmm)
  return null

  function valid(y: number, mo: number, d: number, tm?: string) {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
    const date = `${y}-${pad(mo)}-${pad(d)}`
    return new Date(`${date}T00:00:00Z`).getUTCDate() === d ? { date, time: tm } : null
  }
}

function parseAmount(text: string | undefined): number | null {
  if (!text) return null
  const cleaned = text.replace(/[₹,\s]|INR|Rs\.?/gi, '')
  if (!cleaned || cleaned === '-') return null
  const n = Number(cleaned.replace(/^\((.*)\)$/, '-$1'))
  return Number.isFinite(n) ? n : null
}

/** One statement row, parsed and categorised, before the user confirms it. */
export interface ParsedRow {
  key: string
  line: number
  date: ISODate
  time?: string
  merchantRaw: string
  merchantNormalised: string
  upiReference?: string
  accountLabel?: string
  amount: number
  direction: 'debit' | 'credit'
  suggestion: Suggestion
  /** Already saved earlier (same reference, or same date + amount + narration). */
  duplicate: boolean
}

export interface ParseResult {
  rows: ParsedRow[]
  /** Lines that couldn't be read, with the reason. */
  skipped: { line: number; reason: string }[]
  error?: string
}

export function parseStatementCsv(text: string, mappings: MerchantMapping[], existing: UpiTransaction[]): ParseResult {
  const table = parseCsv(text)
  const found = detectColumns(table)
  if (!found)
    return {
      rows: [],
      skipped: [],
      error: "Couldn't find the columns. The file needs a header row with a date, a description/narration and an amount (or debit/credit) column.",
    }
  const { headerIndex, map } = found
  const seen = seenFrom(existing)
  const rows: ParsedRow[] = []
  const skipped: ParseResult['skipped'] = []

  for (let i = headerIndex + 1; i < table.length; i++) {
    const cells = table[i]
    const line = i + 1
    const get = (c: Column) => (map[c] !== undefined ? (cells[map[c]!] ?? '').trim() : undefined)
    const dateText = get('date')
    const when = dateText ? parseStatementDate(`${dateText} ${get('time') ?? ''}`) : null
    if (!when) {
      // Footer lines ("Opening balance", totals) are expected; only report rows that look like data.
      if (dateText && /\d/.test(dateText)) skipped.push({ line, reason: `Unreadable date "${dateText}"` })
      continue
    }
    const narration = get('narration') ?? ''
    if (!narration) {
      skipped.push({ line, reason: 'No description' })
      continue
    }

    let amount: number | null
    let direction: 'debit' | 'credit'
    const debit = parseAmount(get('debit'))
    const credit = parseAmount(get('credit'))
    if (debit || credit) {
      amount = Math.abs(debit || credit || 0)
      direction = debit ? 'debit' : 'credit'
    } else {
      amount = parseAmount(get('amount'))
      if (amount === null) {
        skipped.push({ line, reason: 'No amount' })
        continue
      }
      const dir = (get('direction') ?? '').toLowerCase()
      // No type column: UPI app exports list payments made, so a plain amount is a debit.
      direction = /cr|credit|received|deposit/.test(dir) ? 'credit' : 'debit'
      amount = Math.abs(amount)
    }
    if (!amount) {
      skipped.push({ line, reason: 'Zero amount' })
      continue
    }

    rows.push(
      finishRow(
        {
          line,
          date: when.date,
          time: when.time,
          narration,
          reference: get('reference')?.replace(/\D/g, '').slice(0, 22) || undefined,
          account: get('account') || undefined,
          amount,
          direction,
        },
        mappings,
        seen,
      ),
    )
  }
  return { rows, skipped }
}

interface RawRow {
  line: number
  date: ISODate
  time?: string
  /** The statement's own text for the payment, kept as-is. */
  narration: string
  /** Who was paid, when the statement says it separately ("Paid to X" → "X"). Used for the merchant key. */
  payee?: string
  reference?: string
  account?: string
  amount: number
  direction: 'debit' | 'credit'
}

type Seen = { refs: Set<string | undefined>; keys: Set<string> }

const seenFrom = (existing: UpiTransaction[]): Seen => ({
  refs: new Set(existing.map((t) => t.upiReference).filter(Boolean)),
  keys: new Set(existing.map((t) => `${t.date}|${t.amount}|${t.merchantRaw}`)),
})

/** Shared last step for every statement format: merchant key, category suggestion, duplicate check. */
function finishRow(r: RawRow, mappings: MerchantMapping[], seen: Seen): ParsedRow {
  const merchantNormalised = normaliseMerchant(r.payee || r.narration)
  const upiReference = r.reference || extractUpiReference(r.narration)
  const suggestion = categorise({ merchantNormalised, merchantRaw: r.narration, direction: r.direction }, mappings)
  const dupKey = `${r.date}|${r.amount}|${r.narration}`
  const duplicate = (!!upiReference && seen.refs.has(upiReference)) || seen.keys.has(dupKey)
  if (upiReference) seen.refs.add(upiReference)
  seen.keys.add(dupKey)
  return {
    key: `r${r.line}`,
    line: r.line,
    date: r.date,
    time: r.time,
    merchantRaw: r.narration,
    merchantNormalised,
    upiReference,
    accountLabel: r.account,
    amount: r.amount,
    direction: r.direction,
    suggestion,
    duplicate,
  }
}

// ------------------------------------------------------------------ PDF statements

/** One visual line of a PDF page: its text pieces left to right, with their x position. */
export interface PdfLine {
  page: number
  cells: { x: number; text: string }[]
}

const dateCell = /^(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})(\s+\d{1,2}:\d{2}(:\d{2})?\s*([AaPp][Mm])?)?$/
const timeCell = /^\d{1,2}:\d{2}(:\d{2})?\s*([AaPp][Mm])?$/
// A money amount: has a currency sign, paise, or Indian/Western digit grouping (so "4203" or a cheque no. isn't one).
const amountCell = /^[-+]?\s*(₹|Rs\.?|INR)?\s*(\d{1,3}(,\d{2,3})+|\d+)(\.\d{1,2})?\s*(Cr|Dr|CR|DR)?\.?$/
const isAmount = (t: string) => amountCell.test(t) && (/₹|Rs|INR|\.\d{1,2}|,/.test(t) || /(Cr|Dr)\.?$/i.test(t))
const directionWord = /^(debit|debited|dr|credit|credited|cr)$/i
const accountCell = /^(paid by|paid to|debited from|credited to|bank account)\s*:?\s+(.+)$/i
const payeePrefix = /^(paid to|received from|self transfer to|transfer to|sent to|money sent to|payment to|money received from)\s+/i
const stopLine = /^(page \d+( of \d+)?|note\b|opening balance|closing balance|total|grand total|statement summary|\*+)/i

/** Column positions from the table header, if the statement has one. */
function findColumns(cells: PdfLine['cells']) {
  const col = (re: RegExp) => cells.find((c) => re.test(c.text.trim()))?.x
  return {
    debit: col(/^(debit|withdrawal|withdrawals|dr|debit amount|withdrawal amt\.?)\b/i),
    credit: col(/^(credit|deposit|deposits|cr|credit amount|deposit amt\.?)\b/i),
    balance: col(/^(balance|closing balance)\b/i),
  }
}

const isHeader = (text: string) => /\bdate\b/i.test(text) && /(amount|debit|withdrawal|credit|deposit|details|narration|description|particulars)/i.test(text)

/**
 * Reads transactions out of a PDF statement's text lines. Works by layout, not by app:
 * a row starts at a line whose first piece is a date and ends at the next one. That covers
 * UPI apps (Google Pay, PhonePe, Paytm: date, "Paid to X", reference, "Paid by bank", amount)
 * and bank statements (date, narration, debit / credit / balance columns).
 */
export function parseStatementPdf(lines: PdfLine[], mappings: MerchantMapping[], existing: UpiTransaction[]): ParseResult & { source?: string } {
  const all = lines.map((l) => l.cells.map((c) => c.text).join(' ')).join('\n')
  const source = /google pay/i.test(all) ? 'Google Pay' : /phonepe/i.test(all) ? 'PhonePe' : /paytm/i.test(all) ? 'Paytm' : undefined
  const seen = seenFrom(existing)
  const rows: ParsedRow[] = []
  const skipped: ParseResult['skipped'] = []
  let columns: ReturnType<typeof findColumns> | null = null
  let block: PdfLine[] = []
  let n = 0

  const flush = () => {
    if (!block.length) return
    n++
    const raw = readBlock(block, columns)
    if (typeof raw === 'string') skipped.push({ line: n, reason: `Page ${block[0].page}: ${raw}` })
    else rows.push(finishRow({ ...raw, line: n }, mappings, seen))
    block = []
  }

  for (const line of lines) {
    const text = line.cells.map((c) => c.text).join(' ').trim()
    if (!text) continue
    if (isHeader(text) && !dateCell.test(line.cells[0]?.text.trim() ?? '')) {
      flush()
      columns = findColumns(line.cells)
      continue
    }
    // Rows only count once the table has started (skips "01 Nov – 30 Nov" period lines above it).
    if (!columns) continue
    if (dateCell.test(line.cells[0]?.text.trim() ?? '')) {
      flush()
      block = [line]
    } else if (block.length && (line.page !== block[0].page || stopLine.test(text))) flush()
    else if (block.length) block.push(line)
  }
  flush()

  if (!columns && !rows.length)
    return { rows, skipped, source, error: "Couldn't find a transaction table in this PDF. If it's a scanned or photographed statement, download it again from the app or bank as a PDF or CSV." }
  return { rows, skipped, source }
}

function readBlock(block: PdfLine[], columns: ReturnType<typeof findColumns> | null): Omit<RawRow, 'line'> | string {
  const [first, ...rest] = block
  const firstText = first.cells[0].text.trim()
  const when = parseStatementDate(firstText)
  if (!when) return `unreadable date "${firstText}"`
  const time = when.time ?? block.flatMap((l) => l.cells).find((c) => timeCell.test(c.text.trim()))?.text.trim()
  const fullTime = time ? parseStatementDate(`${firstText} ${time}`)?.time : undefined
  const blockText = block.map((l) => l.cells.map((c) => c.text).join(' ')).join(' ')

  // Amount and direction.
  const amounts = block.flatMap((l) => l.cells).filter((c) => isAmount(c.text.trim()))
  let amount: number | null = null
  let direction: 'debit' | 'credit' | null = null
  const hasDrCrColumns = columns && columns.debit !== undefined && columns.credit !== undefined
  if (hasDrCrColumns) {
    for (const c of amounts) {
      const targets = [
        ['debit', columns!.debit],
        ['credit', columns!.credit],
        ['balance', columns!.balance],
      ].filter((t): t is [string, number] => t[1] !== undefined)
      const nearest = targets.sort((a, b) => Math.abs(a[1] - c.x) - Math.abs(b[1] - c.x))[0]
      const value = parseAmount(c.text.replace(/(Cr|Dr)\.?$/i, ''))
      if (!value || nearest[0] === 'balance' || amount !== null) continue
      amount = Math.abs(value)
      direction = nearest[0] as 'debit' | 'credit'
    }
  } else if (amounts.length) {
    const c = amounts[0].text.trim()
    amount = Math.abs(parseAmount(c.replace(/(Cr|Dr)\.?$/i, '')) ?? 0) || null
    if (/Cr\.?$/i.test(c)) direction = 'credit'
    else if (/Dr\.?$/i.test(c)) direction = 'debit'
  }
  if (!amount) return 'no amount found'

  // The description: the first line's text pieces that aren't the date, time, amount or a Dr/Cr label.
  // Bank statements wrap long narrations onto the next lines, so take those too.
  const words = (l: PdfLine, skipFirst: boolean) =>
    l.cells
      .slice(skipFirst ? 1 : 0)
      .map((c) => c.text.trim())
      .filter((t) => t && !isAmount(t) && !timeCell.test(t) && !directionWord.test(t) && !dateCell.test(t))
  let narration = words(first, true).join(' ')
  if (hasDrCrColumns) narration = [narration, ...rest.map((l) => words(l, false).join(' '))].filter(Boolean).join(' ')
  if (!narration) narration = rest.map((l) => words(l, false).join(' ')).find((t) => t && !/reference|utr|transaction id/i.test(t)) ?? ''
  narration = narration.replace(/\s+/g, ' ').trim()
  if (!narration) return 'no description'

  if (!direction) {
    const label = block.flatMap((l) => l.cells).find((c) => directionWord.test(c.text.trim()))?.text.trim()
    if (label) direction = /^c/i.test(label) ? 'credit' : 'debit'
    else direction = /^(received from|money received|refund|cashback)/i.test(narration) || /\b(refund|reversal)\b/i.test(narration) ? 'credit' : 'debit'
  }

  const reference =
    blockText.match(/(?:upi reference number|upi ref(?:erence)?(?: no\.?)?|utr(?: no\.?)?|rrn)\s*[:.-]?\s*(\d{10,22})/i)?.[1] ?? extractUpiReference(blockText)
  const account = rest
    .flatMap((l) => l.cells)
    .map((c) => c.text.trim().match(accountCell)?.[2])
    .find(Boolean)
  const payee = narration.replace(payeePrefix, '')

  return { date: when.date, time: fullTime, narration, payee: payee !== narration ? payee : undefined, reference, account, amount, direction }
}

// ------------------------------------------------------------------ reporting

/** Only confirmed outgoing payments count as spending (spec: totals from confirmed, included rows). */
export const countsAsSpending = (t: UpiTransaction) => t.reviewStatus === 'confirmed' && t.direction === 'debit' && t.category !== 'transfers'

export function spendingByCategory(list: UpiTransaction[]): { category: UpiCategory; total: number; count: number }[] {
  const totals = new Map<UpiCategory, { total: number; count: number }>()
  for (const t of list.filter(countsAsSpending)) {
    const cur = totals.get(t.category) ?? { total: 0, count: 0 }
    totals.set(t.category, { total: cur.total + t.amount, count: cur.count + 1 })
  }
  return [...totals.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.total - a.total)
}

// ------------------------------------------------------------------ week-wise / month-wise totals

export type Grouping = 'week' | 'month'

export interface PeriodTotal {
  /** First and last day of the period, clipped to the chosen range. */
  start: ISODate
  end: ISODate
  total: number
  count: number
  byCategory: Partial<Record<UpiCategory, number>>
}

/** Monday of the week the date falls in. */
export const weekStartOf = (d: ISODate): ISODate => addDays(d, -((parseISO(d).getUTCDay() + 6) % 7))

/**
 * Confirmed spending between two dates (inclusive), grouped into Monday–Sunday weeks or calendar
 * months. Every period in the range is listed, including ones with nothing spent, so gaps show.
 */
export function spendingPeriods(list: UpiTransaction[], from: ISODate, to: ISODate, grouping: Grouping): PeriodTotal[] {
  if (from > to) return []
  const periods: PeriodTotal[] = []
  let start = grouping === 'week' ? weekStartOf(from) : startOfMonth(from)
  while (start <= to) {
    const end = grouping === 'week' ? addDays(start, 6) : endOfMonth(start)
    periods.push({ start: start < from ? from : start, end: end > to ? to : end, total: 0, count: 0, byCategory: {} })
    start = addDays(end, 1)
  }
  for (const t of list) {
    if (!countsAsSpending(t) || t.date < from || t.date > to) continue
    const p = periods.find((x) => t.date >= x.start && t.date <= x.end)
    if (!p) continue
    p.total += t.amount
    p.count++
    p.byCategory[t.category] = (p.byCategory[t.category] ?? 0) + t.amount
  }
  return periods
}
