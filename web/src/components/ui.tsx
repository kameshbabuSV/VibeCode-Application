import { CalendarClock, Car, CreditCard, FileText, PiggyBank, Repeat, Lock, Trash2, Users, X, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'
import { initials } from '../lib/format'
import type { ModuleKey, OccurrenceStatus } from '../lib/selectors'
import { useStore, useUser } from '../store/AppStore'
import type { Id } from '../types'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

// ---------------------------------------------------------------- Buttons

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const variants: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm disabled:bg-brand-300',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 shadow-sm',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'bg-white text-rose-600 ring-1 ring-inset ring-rose-200 hover:bg-rose-50',
}

export function Button({
  variant = 'primary',
  size = 'md',
  icon: Icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; icon?: LucideIcon }) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm',
        variants[variant],
        className,
      )}
      {...rest}
    >
      {Icon && <Icon className={size === 'sm' ? 'size-3.5' : 'size-4'} />}
      {children}
    </button>
  )
}

// ---------------------------------------------------------------- Layout bits

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('min-w-0 rounded-xl border border-slate-200 bg-white shadow-xs', className)}>{children}</div>
}

export function CardHeader({ title, subtitle, action, icon: Icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon && <Icon className="mt-0.5 size-4.5 shrink-0 text-slate-400" />}
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function PageHeader({ title, description, actions, badge }: { title: string; description?: string; actions?: ReactNode; badge?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {badge}
        </div>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function StatCard({ label, value, hint, tone = 'default', icon: Icon, className }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'danger' | 'success' | 'brand'; icon?: LucideIcon; className?: string }) {
  const tones = {
    default: 'bg-slate-100 text-slate-600',
    danger: 'bg-rose-50 text-rose-600',
    success: 'bg-emerald-50 text-emerald-600',
    brand: 'bg-brand-50 text-brand-600',
  }
  return (
    <Card className={cx('p-4', className)}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        {Icon && (
          <span className={cx('rounded-lg p-1.5', tones[tone])}>
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <p className={cx('tabular mt-2 text-2xl font-semibold tracking-tight', tone === 'danger' ? 'text-rose-600' : 'text-slate-900')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  )
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="rounded-full bg-slate-100 p-3 text-slate-400">
        <Icon className="size-6" />
      </span>
      <p className="mt-3 font-medium text-slate-700">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-slate-500">{children}</div>}
    </div>
  )
}

export function ProgressBar({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'success' | 'warning' }) {
  const color = { brand: 'bg-brand-500', success: 'bg-emerald-500', warning: 'bg-amber-500' }[tone]
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cx('h-full rounded-full transition-all', color)} style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }} />
    </div>
  )
}

// ---------------------------------------------------------------- Badges

type Tone = 'slate' | 'blue' | 'violet' | 'amber' | 'emerald' | 'rose' | 'sky' | 'orange'
const toneClasses: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  blue: 'bg-brand-50 text-brand-700 ring-brand-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rose: 'bg-rose-50 text-rose-700 ring-rose-200',
  sky: 'bg-sky-50 text-sky-700 ring-sky-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
}

export function Badge({ tone = 'slate', children, icon: Icon, className }: { tone?: Tone; children: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', toneClasses[tone], className)}>
      {Icon && <Icon className="size-3" />}
      {children}
    </span>
  )
}

export const moduleMeta: Record<ModuleKey, { label: string; tone: Tone; icon: LucideIcon; dot: string }> = {
  bills: { label: 'Bill', tone: 'blue', icon: CreditCard, dot: 'bg-brand-500' },
  subscriptions: { label: 'Subscription', tone: 'violet', icon: Repeat, dot: 'bg-violet-500' },
  vehicles: { label: 'Vehicle', tone: 'amber', icon: Car, dot: 'bg-amber-500' },
  savings: { label: 'Savings', tone: 'emerald', icon: PiggyBank, dot: 'bg-emerald-500' },
  documents: { label: 'Document', tone: 'sky', icon: FileText, dot: 'bg-sky-500' },
  reminders: { label: 'Reminder', tone: 'slate', icon: CalendarClock, dot: 'bg-slate-400' },
}

export function ModuleBadge({ module }: { module: ModuleKey }) {
  const m = moduleMeta[module]
  return (
    <Badge tone={m.tone} icon={m.icon}>
      {m.label}
    </Badge>
  )
}

export function StatusBadge({ status, partial }: { status: OccurrenceStatus; partial?: boolean }) {
  switch (status) {
    case 'paid':
      return <Badge tone="emerald">Paid</Badge>
    case 'overdue':
      return <Badge tone="rose">{partial ? 'Partially paid · overdue' : 'Overdue'}</Badge>
    case 'due-today':
      return <Badge tone="orange">{partial ? 'Partial · due today' : 'Due today'}</Badge>
    case 'partial':
      return <Badge tone="amber">Partially paid</Badge>
    default:
      return <Badge tone="slate">Upcoming</Badge>
  }
}

/** A lock next to an item only its owner can see. */
export function PrivateMark() {
  return (
    <span title="Private — only you can see this" className="ml-1.5 inline-flex align-[-2px] text-violet-600">
      <Lock className="size-3.5" aria-label="Private" />
    </span>
  )
}

export function SharedBadge() {
  return (
    <Badge tone="sky" icon={Users}>
      Shared
    </Badge>
  )
}

// ---------------------------------------------------------------- People

export function Avatar({ userId, size = 'md' }: { userId: Id | undefined; size?: 'xs' | 'sm' | 'md' }) {
  const user = useUser(userId)
  if (!user) return null
  return (
    <span
      title={user.name}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2 ring-white',
        user.color,
        size === 'xs' ? 'size-4.5 text-[8px] ring-0' : size === 'sm' ? 'size-6 text-[10px]' : 'size-8 text-xs',
      )}
    >
      {user.avatar ? <span className={size === 'md' ? 'text-base' : size === 'sm' ? 'text-xs' : 'text-[9px]'}>{user.avatar}</span> : initials(user.name)}
    </span>
  )
}

export function PersonName({ userId }: { userId: Id | undefined }) {
  const user = useUser(userId)
  const { raw } = useStore()
  if (!user) return <span className="text-slate-400">—</span>
  return <span>{user.id === raw.currentUserId ? 'You' : user.name.split(' ')[0]}</span>
}

export function Person({ userId }: { userId: Id | undefined }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-slate-700">
      <Avatar userId={userId} size="sm" />
      <PersonName userId={userId} />
    </span>
  )
}

// ---------------------------------------------------------------- Tabs

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: T; label: string; count?: number }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="-mb-px flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          onClick={() => onChange(t.value)}
          className={cx(
            'flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
            value === t.value ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cx('rounded-full px-1.5 py-0.5 text-xs', value === t.value ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500')}>
              {t.count}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

export function Chips<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors',
            value === o.value ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Forms

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

const inputClass =
  'block w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-brand-500 disabled:bg-slate-50 disabled:text-slate-500'

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputClass, props.className)} />
}

export function MoneyInput({
  value,
  onChange,
  symbol = '₹',
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number | ''; onChange: (v: number | '') => void; symbol?: string }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-400">{symbol}</span>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="0.01"
        value={value}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        {...rest}
        className={cx(inputClass, 'tabular', symbol.length > 1 ? 'pl-12' : 'pl-7')}
      />
    </div>
  )
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputClass, 'pr-8', props.className)} />
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className={cx(inputClass, props.className)} />
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        {description && <span className="block text-xs text-slate-500">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-slate-300')}
      >
        <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-5.5' : 'translate-x-0.5')} />
      </button>
    </label>
  )
}

export function ReminderDaysPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const presets = [0, 1, 3, 7, 14, 30]
  const toggle = (n: number) => onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n].sort((a, b) => b - a))
  return (
    <div className="flex flex-wrap gap-1.5">
      {presets.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => toggle(n)}
          className={cx(
            'rounded-md px-2.5 py-1 text-xs font-medium ring-1 ring-inset',
            value.includes(n) ? 'bg-brand-50 text-brand-700 ring-brand-300' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
          )}
        >
          {n === 0 ? 'On due date' : `${n} day${n > 1 ? 's' : ''} before`}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Modal

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg'
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px]" onClick={onClose} />
      <div className={cx('relative flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl', size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:rounded-b-2xl">{footer}</div>}
      </div>
    </div>
  )
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-sm font-medium text-brand-600 hover:text-brand-700">
      {children}
    </Link>
  )
}


// ---------------------------------------------------------------- Confirmation

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Keep it',
  tone = 'danger',
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} autoFocus>
            {cancelLabel}
          </Button>
          <Button
            variant="primary"
            className={tone === 'danger' ? 'bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300' : undefined}
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-slate-600">{message}</div>
    </Modal>
  )
}

export interface ConfirmOptions {
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  onConfirm: () => void
}

/** `const [confirm, dialog] = useConfirm()` — call confirm({...}) and render {dialog}. */
export function useConfirm() {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const dialog = opts ? <ConfirmDialog open {...opts} onClose={() => setOpts(null)} /> : null
  return [setOpts, dialog] as const
}

/** Only a record's owner may delete it; everyone else sees a disabled button explaining why. */
export function useDeletePermission(ownerUserId: Id | undefined) {
  const { raw } = useStore()
  const allowed = ownerUserId === raw.currentUserId
  const owner = raw.users.find((u) => u.id === ownerUserId)
  return { allowed, reason: allowed ? undefined : `Only ${owner?.name ?? 'the owner'} can delete this` }
}

export function DeleteButton({
  ownerUserId,
  onClick,
  label = 'Delete',
  iconOnly = true,
  size = 'sm',
}: {
  ownerUserId?: Id
  onClick: () => void
  label?: string
  iconOnly?: boolean
  size?: 'sm' | 'md'
}) {
  const { allowed, reason } = useDeletePermission(ownerUserId)
  // Records without an owner (e.g. fuel entries) inherit permission from their parent; callers pass the parent's owner.
  return (
    <Button
      size={size}
      variant={iconOnly ? 'ghost' : 'danger'}
      icon={Trash2}
      onClick={onClick}
      disabled={!allowed}
      title={reason ?? label}
      aria-label={label}
      className={iconOnly ? 'hover:bg-rose-50 hover:text-rose-600 disabled:hover:bg-transparent disabled:hover:text-slate-600' : undefined}
    >
      {iconOnly ? undefined : label}
    </Button>
  )
}
