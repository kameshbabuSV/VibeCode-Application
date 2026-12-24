import { CalendarDays, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DueRow } from '../components/DueRow'
import { ItemMenu } from '../components/ItemMenu'
import { Button, Card, CardHeader, EmptyState, PageHeader, cx, moduleMeta } from '../components/ui'
import { addDays, addMonths, endOfMonth, formatFullDate, formatMonth, parseISO, startOfMonth } from '../lib/dates'
import { downloadFile } from '../lib/export'
import { money } from '../lib/format'
import { buildIcs } from '../lib/ics'
import { dueItems, type DueItem } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import type { ISODate } from '../types'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
/** Bills are scheduled about this far ahead, so the calendar stops there. */
const MONTHS_AHEAD = 3
const MONTHS_BACK = 2

export function Calendar() {
  const { data, today } = useStore()
  const [month, setMonth] = useState(startOfMonth(today))
  const [selected, setSelected] = useState<ISODate>(today)
  const items = useMemo(() => dueItems(data, today), [data, today])

  const byDay = useMemo(() => {
    const map = new Map<ISODate, DueItem[]>()
    for (const i of items) map.set(i.dueDate, [...(map.get(i.dueDate) ?? []), i])
    return map
  }, [items])

  // Monday-first grid covering the month.
  const first = startOfMonth(month)
  const lead = (parseISO(first).getUTCDay() + 6) % 7
  const gridStart = addDays(first, -lead)
  const last = endOfMonth(month)
  const weeks = Math.ceil((lead + parseISO(last).getUTCDate()) / 7)
  const days = Array.from({ length: weeks * 7 }, (_, k) => addDays(gridStart, k))

  const minMonth = addMonths(startOfMonth(today), -MONTHS_BACK)
  const maxMonth = addMonths(startOfMonth(today), MONTHS_AHEAD)
  const monthItems = items.filter((i) => i.dueDate >= first && i.dueDate <= last)
  const monthMoney = monthItems.filter((i) => i.module === 'bills' || i.module === 'subscriptions').reduce((s, i) => s + (i.amount ?? 0), 0)
  const dayItems = byDay.get(selected) ?? []

  const exportIcs = () => {
    const upcoming = items.filter((i) => !i.done && i.dueDate >= today)
    downloadFile(`kleanaspect-${today}.ics`, buildIcs(upcoming), 'text/calendar;charset=utf-8')
  }

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Every bill, renewal, expiry and reminder by date."
        actions={
          <Button variant="secondary" icon={Download} onClick={exportIcs}>
            Add to my calendar (.ics)
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
            <div>
              <h2 className="font-semibold text-slate-900">{formatMonth(month)}</h2>
              <p className="text-xs text-slate-500">
                {monthItems.length} items · {money(monthMoney)} in bills and renewals
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" icon={ChevronLeft} disabled={month <= minMonth} onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month" />
              <Button size="sm" variant="secondary" onClick={() => (setMonth(startOfMonth(today)), setSelected(today))}>
                Today
              </Button>
              <Button size="sm" variant="ghost" icon={ChevronRight} disabled={month >= maxMonth} onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month" />
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-slate-100 bg-slate-50 text-center text-xs font-medium text-slate-500">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const list = byDay.get(d) ?? []
              const inMonth = d >= first && d <= last
              const overdue = d < today
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelected(d)}
                  className={cx(
                    'flex min-h-16 flex-col items-stretch gap-1 border-b border-r border-slate-100 p-1.5 text-left transition hover:bg-slate-50 sm:min-h-24',
                    !inMonth && 'bg-slate-50/60 text-slate-400',
                    d === selected && 'ring-2 ring-inset ring-brand-500',
                  )}
                >
                  <span
                    className={cx(
                      'inline-flex size-6 items-center justify-center self-start rounded-full text-xs',
                      d === today ? 'bg-brand-600 font-semibold text-white' : inMonth ? 'text-slate-700' : '',
                    )}
                  >
                    {parseISO(d).getUTCDate()}
                  </span>
                  {/* Phones: dots. Larger screens: titles. */}
                  <span className="flex flex-wrap gap-0.5 sm:hidden">
                    {list.slice(0, 4).map((i) => (
                      <span key={i.id} className={cx('size-1.5 rounded-full', i.done ? 'bg-slate-300' : moduleMeta[i.module].dot)} />
                    ))}
                  </span>
                  <span className="hidden space-y-0.5 sm:block">
                    {list.slice(0, 3).map((i) => (
                      <span
                        key={i.id}
                        className={cx(
                          'flex items-center gap-1 truncate rounded px-1 py-0.5 text-[11px] leading-tight',
                          i.done ? 'text-slate-400 line-through' : overdue ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-700',
                        )}
                      >
                        <span className={cx('size-1.5 shrink-0 rounded-full', moduleMeta[i.module].dot)} />
                        <span className="truncate">{i.title}</span>
                      </span>
                    ))}
                    {list.length > 3 && <span className="block px-1 text-[11px] text-slate-500">+{list.length - 3} more</span>}
                  </span>
                </button>
              )
            })}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={formatFullDate(selected)} subtitle={dayItems.length ? `${dayItems.length} item${dayItems.length > 1 ? 's' : ''}` : undefined} icon={CalendarDays} />
            {dayItems.length ? (
              <div className="divide-y divide-slate-100">
                {dayItems.map((i) => (
                  <DueRow key={i.id} item={i} showDate={false} actions={<ItemMenu item={i} />} />
                ))}
              </div>
            ) : (
              <EmptyState icon={CalendarDays} title="Nothing on this day" />
            )}
          </Card>
          <Card>
            <CardHeader title="In your phone’s calendar" icon={Download} />
            <div className="space-y-2 px-5 pb-4 text-sm text-slate-600">
              <p>“Add to my calendar” downloads the next few months of due dates with reminders at 9 AM. Open the file to add them to Google Calendar, Apple Calendar or Outlook.</p>
              <p className="text-xs text-slate-500">It’s a snapshot: download it again after adding bills. Downloading again updates the same events. A calendar that updates itself will be possible once the app is online.</p>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}
