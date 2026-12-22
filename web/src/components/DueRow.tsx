import { Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatWeekday, relativeDay } from '../lib/dates'
import { money } from '../lib/format'
import type { DueItem, ModuleKey } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import { Avatar, cx, ModuleBadge, moduleMeta } from './ui'

const verbs: Record<ModuleKey, [you: string, other: string]> = {
  bills: ['You pay', 'pays'],
  subscriptions: ['You pay', 'pays'],
  savings: ['You save', 'saves'],
  vehicles: ['You handle', 'handles'],
  documents: ['You renew', 'renews'],
  reminders: ['You', ''],
}

/** "You pay" / "Lekhaa pays" — shown when the login has more than one profile, so it's clear whose job it is. */
export function ResponsibilityTag({ item }: { item: DueItem }) {
  const { raw } = useStore()
  if (raw.users.length < 2 || !item.responsibleUserId) return null
  const isMe = item.responsibleUserId === raw.currentUserId
  const user = raw.users.find((u) => u.id === item.responsibleUserId)
  const [you, other] = verbs[item.module]
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pl-0.5 pr-2 text-xs font-medium ring-1 ring-inset',
        isMe ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'bg-slate-50 text-slate-600 ring-slate-200',
      )}
      title={`${isMe ? 'You are' : `${user?.name} is`} responsible`}
    >
      <Avatar userId={item.responsibleUserId} size="xs" />
      {isMe ? you : `${user?.name.split(' ')[0]} ${other}`}
    </span>
  )
}

/** One line in a cross-module list (dashboard timeline, overdue alerts, reminders). */
export function DueRow({ item, actions, showDate = true, highlight }: { item: DueItem; actions?: ReactNode; showDate?: boolean; highlight?: boolean }) {
  const { today } = useStore()
  const overdue = !item.done && item.dueDate < today
  const Icon = moduleMeta[item.module].icon
  return (
    <div className={cx('flex items-center gap-3 px-5 py-3', highlight && 'bg-amber-50/40')}>
      <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-lg', overdue ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-500')}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link to={item.href} className="truncate font-medium text-slate-900 hover:text-brand-700">
            {item.title}
          </Link>
          {highlight && <Star className="size-3.5 fill-amber-400 text-amber-400" aria-label="Above your important threshold" />}
          <ModuleBadge module={item.module} />
          <ResponsibilityTag item={item} />
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-500">
          {showDate && (
            <span className={cx('font-medium', overdue ? 'text-rose-600' : item.dueDate === today ? 'text-orange-600' : 'text-slate-600')}>
              {overdue ? `Overdue · ${relativeDay(item.dueDate, today)}` : `${relativeDay(item.dueDate, today)} · ${formatWeekday(item.dueDate)}`}
            </span>
          )}
          {showDate && ' · '}
          {item.subtitle}
        </p>
      </div>
      {item.amount !== undefined && <span className={cx('tabular w-24 text-right text-sm font-semibold', overdue ? 'text-rose-600' : 'text-slate-900')}>{money(item.amount)}</span>}
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </div>
  )
}
