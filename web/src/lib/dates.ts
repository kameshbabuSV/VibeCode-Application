import type { ISODate } from '../types'

// All calendar math works on ISO date strings in UTC, so time zones and
// daylight-saving changes never shift a due date by a day.

const pad = (n: number) => String(n).padStart(2, '0')

export function toISO(d: Date): ISODate {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export function parseISO(iso: ISODate): Date {
  return new Date(`${iso}T00:00:00Z`)
}

/** Today's date in the user's local calendar. */
export function todayISO(): ISODate {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function addDays(iso: ISODate, days: number): ISODate {
  const d = parseISO(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return toISO(d)
}

function daysInMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
}

/** Adds months, clamping to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: ISODate, months: number, anchorDay?: number): ISODate {
  const d = parseISO(iso)
  const day = anchorDay ?? d.getUTCDate()
  const total = d.getUTCMonth() + months
  const year = d.getUTCFullYear() + Math.floor(total / 12)
  const month = ((total % 12) + 12) % 12
  const clamped = Math.min(day, daysInMonth(year, month))
  return toISO(new Date(Date.UTC(year, month, clamped)))
}

/** Whole days from a to b (positive when b is later). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000)
}

export function startOfMonth(iso: ISODate): ISODate {
  return `${iso.slice(0, 7)}-01`
}

export function endOfMonth(iso: ISODate): ISODate {
  return addDays(addMonths(startOfMonth(iso), 1), -1)
}

export function sameMonth(a: ISODate, b: ISODate) {
  return a.slice(0, 7) === b.slice(0, 7)
}

export function dayOfMonth(iso: ISODate) {
  return parseISO(iso).getUTCDate()
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: 'UTC' })
const shortFmt = fmt({ day: 'numeric', month: 'short' })
const longFmt = fmt({ day: 'numeric', month: 'short', year: 'numeric' })
const monthFmt = fmt({ month: 'long', year: 'numeric' })
const weekdayFmt = fmt({ weekday: 'short', day: 'numeric', month: 'short' })
const fullFmt = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export const formatDate = (iso: ISODate) => shortFmt.format(parseISO(iso))
export const formatDateLong = (iso: ISODate) => longFmt.format(parseISO(iso))
export const formatMonth = (iso: ISODate) => monthFmt.format(parseISO(iso))
export const formatWeekday = (iso: ISODate) => weekdayFmt.format(parseISO(iso))
export const formatFullDate = (iso: ISODate) => fullFmt.format(parseISO(iso))

/** "Today", "Tomorrow", "in 5 days", "3 days ago". */
export function relativeDay(iso: ISODate, today: ISODate): string {
  const n = diffDays(today, iso)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  if (n > 0) return n < 60 ? `in ${n} days` : `in ${Math.round(n / 30)} months`
  return -n < 60 ? `${-n} days ago` : `${Math.round(-n / 30)} months ago`
}
