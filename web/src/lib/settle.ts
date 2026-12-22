import type { AppData, Id, ISODate, OwingQuery, Payment, SettleEntry } from '../types'

// Settle up: when a member pays for something another member is responsible for, the responsible
// member owes the payer. Every line below means "forUserId owes paidByUserId `amount`"; a settlement
// (B paying A back) is the same line the other way round, so it cancels B's debt.

export interface OwingLine {
  /** 'se:<entry id>' or 'p:<payment id>'. */
  key: string
  kind: 'expense' | 'settlement'
  title: string
  amount: number
  date: ISODate
  /** Who paid (is owed). */
  paidByUserId: Id
  /** Who owes. */
  forUserId: Id
  /** Queried lines don't count until the query is cleared. */
  query?: OwingQuery
  createdByUserId: Id
  createdAt: string
  /** Where the line came from. */
  entry?: SettleEntry
  payment?: Payment
  /** The bill or subscription a payment line belongs to. */
  href?: string
}

/** A net balance between two members: `from` owes `to`. */
export interface PairBalance {
  from: Id
  to: Id
  amount: number
  /** The counted lines between the two, newest first. */
  lines: OwingLine[]
  /** When the balance last went from settled to owing (for "unsettled for N days"). */
  since: ISODate
}

/** Paying your own responsibility owes nobody; paying someone else's defaults to them owing you. */
export function defaultOnBehalf(payerId: Id, responsibleId: Id | undefined): Id | '' {
  return responsibleId && responsibleId !== payerId ? responsibleId : ''
}

/** Who owes the payer when a payment is matched to a bill or subscription (nobody for private items). */
export function owerFor(item: { responsibleUserId?: Id; isPrivate?: boolean } | undefined, payerId: Id): Id | undefined {
  return item && !item.isPrivate && item.responsibleUserId && item.responsibleUserId !== payerId ? item.responsibleUserId : undefined
}

/** UPI rows whose "For" can be set: money paid out, shared, and not already a bill or subscription payment. */
export function canSetUpiFor(t: { direction: string; isPrivate?: boolean; linkedPaymentId?: Id }): boolean {
  return t.direction === 'debit' && !t.isPrivate && !t.linkedPaymentId
}

/**
 * "Usually for X": the merchant's last two shared payments were both recorded as for the same
 * member (someone other than this payer). Only a suggestion — never applied on its own.
 */
export function usualFor(
  data: Pick<AppData, 'upiTransactions' | 'settleEntries'>,
  merchantKey: string,
  payerId: Id,
  excludeId?: Id,
): Id | undefined {
  if (!merchantKey) return undefined
  const recent = data.upiTransactions
    .filter((t) => t.id !== excludeId && t.merchantNormalised === merchantKey && canSetUpiFor(t))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 2)
  if (recent.length < 2) return undefined
  const fors = recent.map((t) => data.settleEntries.find((e) => e.upiTransactionId === t.id && e.kind === 'expense')?.forUserId)
  return fors[0] && fors.every((f) => f === fors[0]) && fors[0] !== payerId ? fors[0] : undefined
}

/** For money received: the member it seems to come from (their name or UPI ID is in the statement line). */
export function creditFromMember(
  t: { direction: string; merchantRaw: string; merchantNormalised: string; paidByUserId: Id; linkedPaymentId?: Id },
  members: { id: Id; name: string; upiId?: string }[],
): Id | undefined {
  if (t.direction !== 'credit' || t.linkedPaymentId) return undefined
  const text = `${t.merchantRaw} ${t.merchantNormalised}`.toUpperCase()
  const words = new Set(text.split(/[^A-Z0-9]+/).filter(Boolean))
  return members.find((m) => {
    if (m.id === t.paidByUserId) return false
    if (m.upiId && text.includes(m.upiId.toUpperCase())) return true
    const first = m.name.trim().split(/\s+/)[0]?.toUpperCase() ?? ''
    return first.length >= 3 && words.has(first)
  })?.id
}

const round = (n: number) => Math.round(n * 100) / 100

export function owingLines(data: Pick<AppData, 'settleEntries' | 'payments' | 'bills' | 'subscriptions'>): OwingLine[] {
  const lines: OwingLine[] = data.settleEntries.map((e) => ({
    key: `se:${e.id}`,
    kind: e.kind,
    title: e.kind === 'settlement' ? 'Settle-up payment' : e.title || 'Paid on behalf',
    amount: e.amount,
    date: e.date,
    paidByUserId: e.paidByUserId,
    forUserId: e.forUserId,
    query: e.query,
    createdByUserId: e.createdByUserId,
    createdAt: e.createdAt,
    entry: e,
  }))
  const bills = new Map(data.bills.map((b) => [b.id, b.name]))
  const subs = new Map(data.subscriptions.map((s) => [s.id, s.name]))
  for (const p of data.payments) {
    if (!p.onBehalfOfUserId || p.onBehalfOfUserId === p.paidByUserId) continue
    const isBill = p.itemKind === 'bill'
    lines.push({
      key: `p:${p.id}`,
      kind: 'expense',
      title: (isBill ? bills.get(p.itemId) : subs.get(p.itemId)) ?? (isBill ? 'A bill' : 'A subscription'),
      amount: p.amount,
      date: p.paidOn,
      paidByUserId: p.paidByUserId,
      forUserId: p.onBehalfOfUserId,
      query: p.owingQuery,
      createdByUserId: p.paidByUserId,
      createdAt: p.recordedAt,
      payment: p,
      href: isBill ? `/bills/${p.itemId}` : `/subscriptions/${p.itemId}`,
    })
  }
  return lines.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}

const pairKey = (a: Id, b: Id) => (a < b ? `${a}|${b}` : `${b}|${a}`)

/** One net balance per pair of members, biggest first. Queried lines are left out. */
export function balances(lines: OwingLine[]): PairBalance[] {
  const pairs = new Map<string, OwingLine[]>()
  for (const l of lines) {
    if (l.query || l.paidByUserId === l.forUserId) continue
    const k = pairKey(l.paidByUserId, l.forUserId)
    pairs.set(k, [...(pairs.get(k) ?? []), l])
  }
  const out: PairBalance[] = []
  for (const [k, pairLines] of pairs) {
    const [a, b] = k.split('|')
    // Positive: a owes b. Walk oldest first to find when the current balance started.
    let net = 0
    let since = ''
    for (const l of [...pairLines].sort((x, y) => x.date.localeCompare(y.date) || x.createdAt.localeCompare(y.createdAt))) {
      const before = net
      net = round(net + (l.forUserId === a ? l.amount : -l.amount))
      if (Math.abs(before) < 0.005 && Math.abs(net) >= 0.005) since = l.date
      // Crossing zero (overpaid) starts a new debt the other way round.
      else if (Math.sign(before) !== Math.sign(net) && Math.abs(net) >= 0.005) since = l.date
    }
    if (Math.abs(net) < 0.005) continue
    out.push({ from: net > 0 ? a : b, to: net > 0 ? b : a, amount: Math.abs(net), lines: pairLines, since })
  }
  return out.sort((x, y) => y.amount - x.amount)
}

/** What a member is owed (positive) or owes (negative) across the household. */
export function netFor(all: PairBalance[], me: Id): number {
  return round(all.reduce((sum, b) => sum + (b.to === me ? b.amount : b.from === me ? -b.amount : 0), 0))
}

/** Lines someone else recorded that make `me` owe, added after `seenAt`. */
export function newForMe(lines: OwingLine[], me: Id, seenAt: string | null): OwingLine[] {
  return lines.filter((l) => l.forUserId === me && l.createdByUserId !== me && l.kind === 'expense' && (!seenAt || l.createdAt > seenAt))
}

// When this profile last opened Settle up (per device), for the "New for you" badge.
const seenKey = (me: Id) => `life-maintenance:settle-seen:${me}`
export function readSettleSeen(me: Id): string | null {
  try {
    return localStorage.getItem(seenKey(me))
  } catch {
    return null
  }
}
export function markSettleSeen(me: Id, at = new Date().toISOString()) {
  try {
    localStorage.setItem(seenKey(me), at)
    window.dispatchEvent(new Event('settle-seen'))
  } catch {
    // Private browsing: the badge just stays until the next visit.
  }
}
