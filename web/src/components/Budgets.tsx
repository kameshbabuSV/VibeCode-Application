import { PiggyBank, Scale, Target } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { budgetStatuses, moneyFlow, type BudgetStatus } from '../lib/budgets'
import { formatDate, formatMonth } from '../lib/dates'
import { money } from '../lib/format'
import { upiCategories, upiCategoryColor, upiCategoryLabel } from '../lib/upi'
import { useStore } from '../store/AppStore'
import type { Id, UpiCategory } from '../types'
import { Button, Card, CardHeader, EmptyState, Modal, MoneyInput, PersonName, TextLink, cx } from './ui'

const levelColor = { ok: 'bg-emerald-500', warn: 'bg-amber-500', over: 'bg-rose-500' } as const
const budgetName = (b: BudgetStatus) => (b.budget.category ? upiCategoryLabel[b.budget.category] : 'All everyday spending')

function BudgetRow({ s }: { s: BudgetStatus }) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 text-slate-700">
          <span className={cx('size-2.5 rounded-full', s.budget.category ? upiCategoryColor[s.budget.category] : 'bg-slate-700')} />
          {budgetName(s)}
        </span>
        <span className="tabular text-slate-600">
          <span className={cx('font-medium', s.level === 'over' ? 'text-rose-600' : 'text-slate-900')}>{money(s.spent)}</span> / {money(s.budget.monthlyLimit)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={cx('h-full rounded-full', levelColor[s.level])} style={{ width: `${Math.min(100, s.percent)}%` }} />
      </div>
      <p className={cx('mt-1 text-xs', s.level === 'over' ? 'text-rose-600' : s.level === 'warn' ? 'text-amber-700' : 'text-slate-500')}>
        {s.level === 'over' ? `${money(-s.left)} over budget` : `${money(s.left)} left · ${Math.round(s.percent)}% used`}
      </p>
    </li>
  )
}

/** Budgets for one month, on the UPI page. */
export function BudgetsCard({ month }: { month: string }) {
  const { data } = useStore()
  const [editing, setEditing] = useState(false)
  const statuses = budgetStatuses(data, month)
  return (
    <Card>
      <CardHeader
        title="Budgets"
        subtitle={`${formatMonth(`${month}-01`)} · everyday UPI spending`}
        icon={Target}
        action={
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
            {statuses.length ? 'Edit' : 'Set budgets'}
          </Button>
        }
      />
      {statuses.length ? (
        <ul className="space-y-3 px-5 py-4">
          {statuses.map((s) => (
            <BudgetRow key={s.budget.id} s={s} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={Target} title="No budgets yet">
          Set a monthly limit for food, groceries or all spending. You’ll see a warning at 80%.
        </EmptyState>
      )}
      {editing && <BudgetModal onClose={() => setEditing(false)} />}
    </Card>
  )
}

/** Budgets at 80% or more this month, on the dashboard. */
export function BudgetAlerts() {
  const { data, today } = useStore()
  const alerts = budgetStatuses(data, today.slice(0, 7)).filter((s) => s.level !== 'ok')
  if (!alerts.length) return null
  return (
    <Card className={alerts.some((a) => a.level === 'over') ? 'border-rose-200' : 'border-amber-200'}>
      <CardHeader title="Budgets to watch" subtitle={formatMonth(today)} icon={Target} action={<TextLink to="/upi">UPI payments</TextLink>} />
      <ul className="space-y-3 px-5 py-4">
        {alerts.map((s) => (
          <BudgetRow key={s.budget.id} s={s} />
        ))}
      </ul>
    </Card>
  )
}

export function BudgetModal({ onClose }: { onClose: () => void }) {
  const { data, saveBudgets } = useStore()
  const spendCategories = upiCategories.filter((c) => c.value !== 'transfers' && c.value !== 'uncategorized' && c.value !== 'sip')
  const limitOf = (c?: UpiCategory) => data.budgets.find((b) => (b.category ?? null) === (c ?? null))?.monthlyLimit ?? ''
  const [values, setValues] = useState<Record<string, number | ''>>(() =>
    Object.fromEntries([['all', limitOf(undefined)], ...spendCategories.map((c) => [c.value, limitOf(c.value)])]),
  )
  const set = (k: string, v: number | '') => setValues((s) => ({ ...s, [k]: v }))
  const save = () => {
    saveBudgets(Object.entries(values).map(([k, v]) => ({ category: k === 'all' ? undefined : (k as UpiCategory), monthlyLimit: v === '' ? 0 : v })))
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Monthly budgets"
      description="Limits for everyday UPI spending each month. Leave a box empty for no limit. Bill and subscription payments aren't counted here."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>Save budgets</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
          <span className="text-sm font-medium text-slate-800">All everyday spending</span>
          <div className="w-40">
            <MoneyInput value={values.all} onChange={(v) => set('all', v)} placeholder="No limit" />
          </div>
        </div>
        {spendCategories.map((c) => (
          <div key={c.value} className="flex items-center justify-between gap-3 px-3">
            <span className="flex items-center gap-2 text-sm text-slate-700">
              <span className={cx('size-2.5 rounded-full', c.color)} />
              {c.label}
            </span>
            <div className="w-40">
              <MoneyInput value={values[c.value]} onChange={(v) => set(c.value, v)} placeholder="No limit" />
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}

/** Income vs commitments vs spending for this month. */
export function MoneyFlowCard({ onlyUserId }: { onlyUserId?: Id }) {
  const { data, today } = useStore()
  const flow = moneyFlow(data, today, onlyUserId)
  if (!flow.income && !flow.spending && !flow.paid) {
    return (
      <Card>
        <CardHeader title="Money this month" icon={Scale} />
        <EmptyState icon={PiggyBank} title="Where does the salary go?">
          Add your take-home salary in <Link to="/settings" className="font-medium text-brand-600">Settings</Link>, and other money coming in on the <Link to="/income" className="font-medium text-brand-600">Income</Link> page, to see it against bills and spending.
        </EmptyState>
      </Card>
    )
  }
  const total = Math.max(flow.income, flow.paid + flow.due + flow.spending, 1)
  const pct = (n: number) => `${(Math.max(0, n) / total) * 100}%`
  return (
    <Card>
      <CardHeader title="Money this month" subtitle={onlyUserId ? 'Yours' : 'Household'} icon={Scale} />
      <div className="px-5 py-4">
        <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
          <div className="bg-brand-500" style={{ width: pct(flow.paid) }} title="Already paid" />
          <div className="bg-brand-300" style={{ width: pct(flow.due) }} title="Still due" />
          <div className="bg-orange-400" style={{ width: pct(flow.spending) }} title="Everyday spending" />
          {flow.left > 0 && <div className="bg-emerald-400" style={{ width: pct(flow.left) }} title="Left" />}
        </div>
        <dl className="mt-4 space-y-2 text-sm">
          <Line label="Income" value={money(flow.income)} strong />
          {flow.otherIncome > 0 && (
            <p className="-mt-1 text-xs text-slate-500">
              {money(flow.salaries)} salary + {money(flow.otherIncome)} <Link to="/income" className="font-medium text-brand-600">other income</Link>
            </p>
          )}
          <Line dot="bg-brand-500" label="Already paid (bills, subscriptions, savings, vehicles)" value={`− ${money(Math.round(flow.paid))}`} />
          <Line dot="bg-brand-300" label={`Still due by ${formatDate(flow.monthEnd)}`} value={`− ${money(Math.round(flow.due))}`} />
          <Line dot="bg-orange-400" label="Everyday UPI spending so far" value={`− ${money(flow.spending)}`} />
          <div className="border-t border-slate-100 pt-2">
            <Line
              dot={flow.left >= 0 ? 'bg-emerald-400' : 'bg-rose-500'}
              label={flow.left >= 0 ? 'Left this month' : 'Short this month'}
              value={money(Math.abs(Math.round(flow.left)))}
              strong
              tone={flow.left >= 0 ? 'text-emerald-700' : 'text-rose-600'}
            />
          </div>
        </dl>
        {flow.missingSalary.length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            No salary set for{' '}
            {flow.missingSalary.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <PersonName userId={id} />
              </span>
            ))}
            , so income may be higher.
          </p>
        )}
      </div>
    </Card>
  )
}

function Line({ label, value, dot, strong, tone }: { label: string; value: string; dot?: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="flex items-center gap-2 text-slate-600">
        {dot && <span className={cx('size-2 shrink-0 rounded-full', dot)} />}
        {label}
      </dt>
      <dd className={cx('tabular shrink-0', strong ? 'font-semibold' : '', tone ?? 'text-slate-900')}>{value}</dd>
    </div>
  )
}
