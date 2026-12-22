import { Car, CreditCard, FileText, PiggyBank, Repeat, Search, Smartphone, StickyNote, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatDate } from '../lib/dates'
import { billCategoryLabel, householdDocumentKindLabel, money, subscriptionCategoryLabel } from '../lib/format'
import { upiCategoryLabel } from '../lib/upi'
import { useStore } from '../store/AppStore'
import { cx } from './ui'

interface Hit {
  key: string
  icon: LucideIcon
  title: string
  detail: string
  href: string
  group: string
  /** Lower is better. */
  rank: number
}

export interface PageLink {
  to: string
  label: string
  icon: LucideIcon
}

/** Ctrl/⌘ K (or "/") anywhere: find any bill, subscription, vehicle, goal, document, reminder, UPI payment or page. */
export function SearchPalette({ open, onClose, pages }: { open: boolean; onClose: () => void; pages: PageLink[] }) {
  return open ? <Palette onClose={onClose} pages={pages} /> : null
}

function Palette({ onClose, pages }: { onClose: () => void; pages: PageLink[] }) {
  const { data } = useStore()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLUListElement>(null)

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase()
    const score = (...fields: (string | undefined)[]) => {
      if (!q) return -1
      let best = -1
      for (const f of fields) {
        const v = f?.toLowerCase()
        if (!v) continue
        const i = v.indexOf(q)
        if (i === -1) continue
        const r = i === 0 ? 0 : v.includes(` ${q}`) ? 1 : 2
        if (best === -1 || r < best) best = r
      }
      return best
    }
    const out: Hit[] = []
    const add = (h: Omit<Hit, 'rank'>, rank: number) => rank >= 0 && out.push({ ...h, rank })

    for (const p of pages) add({ key: `page:${p.to}`, icon: p.icon, title: p.label, detail: 'Page', href: p.to, group: 'Pages' }, q ? score(p.label) : -1)
    for (const b of data.bills)
      add({ key: `b:${b.id}`, icon: CreditCard, title: b.name, detail: `${billCategoryLabel[b.category]} · ${money(b.amount)}${b.status !== 'active' ? ` · ${b.status}` : ''}`, href: `/bills/${b.id}`, group: 'Bills' }, score(b.name, b.notes, billCategoryLabel[b.category], b.loan?.lender, b.card?.issuer, b.payeeUpiId))
    for (const s of data.subscriptions)
      add({ key: `s:${s.id}`, icon: Repeat, title: s.name, detail: `${subscriptionCategoryLabel[s.category]} · ${money(s.price)} · renews ${formatDate(s.nextRenewalDate)}`, href: `/subscriptions/${s.id}`, group: 'Subscriptions' }, score(s.name, s.notes))
    for (const v of data.vehicles)
      add({ key: `v:${v.id}`, icon: Car, title: v.name, detail: v.registration, href: `/vehicles?v=${v.id}`, group: 'Vehicles' }, score(v.name, v.registration))
    for (const g of data.savingsGoals) add({ key: `g:${g.id}`, icon: PiggyBank, title: g.name, detail: 'Savings', href: `/savings?g=${g.id}`, group: 'Savings' }, score(g.name))
    for (const d of data.documents)
      add({ key: `d:${d.id}`, icon: FileText, title: d.title, detail: [householdDocumentKindLabel[d.kind], d.number, d.expiresOn && `expires ${formatDate(d.expiresOn)}`].filter(Boolean).join(' · '), href: `/documents?d=${d.id}`, group: 'Documents' }, score(d.title, d.number, d.notes, householdDocumentKindLabel[d.kind]))
    for (const c of data.customReminders) add({ key: `r:${c.id}`, icon: StickyNote, title: c.title, detail: `Reminder · ${formatDate(c.date)}`, href: '/reminders', group: 'Reminders' }, score(c.title, c.notes))
    // UPI payments: newest few per merchant only.
    const upi = [...data.upiTransactions].sort((a, b) => b.date.localeCompare(a.date))
    let upiCount = 0
    for (const t of upi) {
      if (upiCount >= 8) break
      const r = score(t.merchantRaw, t.merchantNormalised, t.upiReference, t.note)
      if (r < 0) continue
      upiCount++
      add({ key: `u:${t.id}`, icon: Smartphone, title: t.merchantRaw, detail: `${money(t.amount)} · ${formatDate(t.date)} · ${upiCategoryLabel[t.category]}`, href: `/upi?q=${encodeURIComponent(t.merchantNormalised)}&m=${t.date.slice(0, 7)}`, group: 'UPI payments' }, r + 1)
    }
    if (!q) return pages.map((p): Hit => ({ key: `page:${p.to}`, icon: p.icon, title: p.label, detail: 'Page', href: p.to, group: 'Go to', rank: 0 }))
    const order = ['Pages', 'Bills', 'Subscriptions', 'Documents', 'Vehicles', 'Savings', 'Reminders', 'UPI payments']
    return out.sort((a, b) => a.rank - b.rank || order.indexOf(a.group) - order.indexOf(b.group)).slice(0, 30)
  }, [data, pages, query])

  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const go = (h: Hit | undefined) => {
    if (!h) return
    onClose()
    navigate(h.href)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 px-4 pt-[12vh]" onMouseDown={onClose}>
      <div className="w-full max-w-xl overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-slate-200" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Search">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4">
          <Search className="size-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              else if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, hits.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              }
              else if (e.key === 'Enter') go(hits[active])
            }}
            placeholder="Search bills, documents, payments…"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
          <kbd className="rounded border border-slate-200 px-1.5 text-[10px] text-slate-400">Esc</kbd>
        </div>
        <ul ref={list} className="max-h-[60vh] overflow-y-auto py-1">
          {hits.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">Nothing matches “{query}”.</li>}
          {hits.map((h, i) => (
            <li key={h.key}>
              {(i === 0 || hits[i - 1].group !== h.group) && <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{h.group}</p>}
              <button
                type="button"
                data-i={i}
                onMouseMove={() => setActive(i)}
                onClick={() => go(h)}
                className={cx('flex w-full items-center gap-3 px-4 py-2 text-left', i === active ? 'bg-brand-50' : '')}
              >
                <h.icon className="size-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-slate-900">{h.title}</span>
                  <span className="block truncate text-xs text-slate-500">{h.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
