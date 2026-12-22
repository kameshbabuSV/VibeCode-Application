import type { ISODate } from '../types'
import { addDays } from './dates'
import { money } from './format'
import type { DueItem } from './selectors'

// An iCalendar (.ics) file of upcoming due dates, for Google Calendar, Apple Calendar or Outlook.
// Each item becomes an all-day event with alarms at 9 AM on its reminder days. Importing it again
// updates the same events (stable UIDs). A live subscription feed needs the app to be hosted.

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const day = (iso: ISODate) => iso.replace(/-/g, '')

/** Lines longer than 75 octets are folded (RFC 5545). */
function fold(line: string) {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const out: string[] = []
  let cur = ''
  let len = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ''
      len = 0
    }
    cur += ch
    len += n
  }
  out.push(cur)
  return out.join('\r\n ')
}

export function buildIcs(items: DueItem[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KleanAspect//Due dates//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:KleanAspect']
  for (const i of items) {
    const summary = i.amount ? `${i.title} · ${money(i.amount)}` : i.title
    lines.push(
      'BEGIN:VEVENT',
      // Kept from the app's first name: changing it would duplicate events already added to people's calendars.
      `UID:${i.id.replace(/[^a-zA-Z0-9:_-]/g, '_')}@life-maintenance`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(i.dueDate)}`,
      `DTEND;VALUE=DATE:${day(addDays(i.dueDate, 1))}`,
      `SUMMARY:${esc(summary)}`,
      `DESCRIPTION:${esc(i.subtitle)}`,
      'TRANSP:TRANSPARENT',
    )
    for (const n of [...new Set([...i.reminderDays, 0])].sort((a, b) => b - a)) {
      // 9 AM, n days before the (midnight) start of the all-day event.
      const hours = n * 24 - 9
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(summary)}`, `TRIGGER:${hours >= 0 ? '-' : ''}PT${Math.abs(hours)}H`, 'END:VALARM')
    }
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
