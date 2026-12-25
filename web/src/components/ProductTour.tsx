import { ArrowLeft, ArrowRight, Bell, CalendarRange, Check, LayoutGrid, ListChecks, Plus, Search, Sparkles, UserRound, Wallet, X, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { useCurrentUser, useStore } from '../store/AppStore'
import { cx } from './ui'

/**
 * The product tour: shown the first time each profile opens the dashboard (and from Settings → "Take the tour").
 * Each step points at a real part of the screen, marked with `data-tour="…"`. When that part isn't on screen
 * (the sidebar on a phone, say), the step is shown in the middle instead.
 */

interface Step {
  /** `data-tour` value of the element to point at; none = a card in the middle. */
  target?: string
  icon: LucideIcon
  title: string
  body: ReactNode
}

function useSteps(): Step[] {
  const { data } = useStore()
  const user = useCurrentUser()
  const shared = data.users.length > 1
  return [
    {
      icon: Sparkles,
      title: `Welcome, ${user.name.split(' ')[0]}`,
      body: (
        <>
          KleanAspect keeps track of the things that keep a home running: bills, subscriptions, vehicles, savings, documents and
          reminders. You get told before anything is due, so nothing slips. Here’s a quick look around. It takes about a minute.
        </>
      ),
    },
    {
      target: 'summary',
      icon: Wallet,
      title: 'Your money at a glance',
      body: 'How much is left to spend this month, what’s due in the next 30 days, anything overdue, what you’ve paid this month, and how much you’re committed to each month.',
    },
    {
      target: 'timeline',
      icon: CalendarRange,
      title: 'What’s coming up',
      body: (
        <>
          Every bill, renewal, expiry and reminder in date order. Tap <b>Pay</b> when you’ve paid something. If a bill has the payee’s UPI ID,
          Pay can open your UPI app with the amount filled in.
        </>
      ),
    },
    {
      target: 'add',
      icon: Plus,
      title: 'Add what you pay',
      body: 'Add bills and subscriptions here, one-time or recurring. The “Get set up” list helps you add the common ones in one go.',
    },
    {
      target: 'nav',
      icon: LayoutGrid,
      title: 'Everything has its place',
      body: (
        <>
          Bills, subscriptions, UPI spending and budgets, vehicles, savings, a calendar and a documents vault, each with its own page.
          <span className="mt-1 block text-slate-500">On a phone, tap ☰ to open this menu.</span>
        </>
      ),
    },
    {
      target: 'search',
      icon: Search,
      title: 'Find anything',
      body: (
        <>
          Search bills, documents, payments and pages. On a computer, press <kbd className="rounded border border-slate-300 px-1 text-xs">Ctrl K</kbd> or{' '}
          <kbd className="rounded border border-slate-300 px-1 text-xs">/</kbd> from anywhere.
        </>
      ),
    },
    {
      target: 'reminders',
      icon: Bell,
      title: 'Reminders',
      body: 'Things due today or overdue are counted here. Open it to mark them done, snooze them, or add your own reminders.',
    },
    {
      target: 'profile',
      icon: UserRound,
      title: shared ? 'Your profile, your PIN' : 'Your profile',
      body: shared ? (
        <>
          Everyone has their own profile and PIN. Tick <b>Private</b> on anything only you should see. Others won’t see it, not even the admin.
          Use <b>Switch profile</b> when someone else picks up the device.
        </>
      ) : (
        <>
          Your profile opens with your PIN and locks itself after a few minutes. Running the home with someone? Add them as a member
          later; each person gets their own profile and PIN.
        </>
      ),
    },
    {
      icon: ListChecks,
      title: 'You’re all set',
      body: 'Start by adding your regular bills. You can take this tour again any time from Settings.',
    },
  ]
}

/** The first element with this `data-tour` value that is actually on screen. */
function findTarget(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') return el
  }
  return null
}

const PAD = 6
const GAP = 12
const MARGIN = 12

interface Box {
  top: number
  left: number
  width: number
  height: number
}

/** Where the card goes: below, above, right or left of the highlighted area, whichever fits; else at the bottom. */
function placeCard(hole: Box | null, card: { width: number; height: number }) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const clampX = (x: number) => Math.min(Math.max(x, MARGIN), vw - card.width - MARGIN)
  const clampY = (y: number) => Math.min(Math.max(y, MARGIN), vh - card.height - MARGIN)
  if (!hole) return { left: (vw - card.width) / 2, top: Math.max(MARGIN, (vh - card.height) / 2) }
  const below = hole.top + hole.height + GAP
  if (below + card.height <= vh - MARGIN) return { left: clampX(hole.left), top: below }
  const above = hole.top - GAP - card.height
  if (above >= MARGIN) return { left: clampX(hole.left), top: above }
  const right = hole.left + hole.width + GAP
  if (right + card.width <= vw - MARGIN) return { left: right, top: clampY(hole.top) }
  const left = hole.left - GAP - card.width
  if (left >= MARGIN) return { left, top: clampY(hole.top) }
  return { left: clampX((vw - card.width) / 2), top: vh - card.height - MARGIN }
}

export function ProductTour({ onClose }: { onClose: () => void }) {
  const steps = useSteps()
  const [index, setIndex] = useState(0)
  const [hole, setHole] = useState<Box | null>(null)
  const [cardEl, setCardEl] = useState<HTMLDivElement | null>(null)
  const [cardPos, setCardPos] = useState<{ top: number; left: number } | null>(null)
  const step = steps[index]
  const last = index === steps.length - 1

  const measure = useCallback(() => {
    const el = step.target ? findTarget(step.target) : null
    if (!el) {
      setHole(null)
      return
    }
    const r = el.getBoundingClientRect()
    // A tall element (the sidebar) is cut to the screen so the card still fits beside it.
    const top = Math.max(r.top - PAD, 4)
    const bottom = Math.min(r.bottom + PAD, window.innerHeight - 4)
    setHole({ top, left: Math.max(r.left - PAD, 4), width: Math.min(r.width + PAD * 2, window.innerWidth - 8), height: Math.max(bottom - top, 0) })
  }, [step.target])

  // Bring the step's element into view, then follow it while the page scrolls or resizes.
  useLayoutEffect(() => {
    const el = step.target ? findTarget(step.target) : null
    if (el) {
      const r = el.getBoundingClientRect()
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? 'start' : 'center' })
    }
    measure()
    let frame = 0
    const again = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    window.addEventListener('resize', again)
    window.addEventListener('scroll', again, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', again)
      window.removeEventListener('scroll', again, true)
    }
  }, [step.target, measure])

  useLayoutEffect(() => {
    if (!cardEl) return
    setCardPos(placeCard(hole, { width: cardEl.offsetWidth, height: cardEl.offsetHeight }))
  }, [hole, cardEl, index])

  const next = useCallback(() => (last ? onClose() : setIndex((i) => i + 1)), [last, onClose])
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault()
        next()
      } else if (e.key === 'ArrowLeft') back()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [next, back, onClose])

  useEffect(() => {
    cardEl?.focus()
  }, [cardEl, index])

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Product tour">
      {/* Blocks the page; the dimming comes from the spotlight's shadow (or this layer when there's no spotlight). */}
      <div className={cx('absolute inset-0', !hole && 'bg-slate-900/55')} />
      {hole && (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-brand-400 transition-all duration-200"
          style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height, boxShadow: '0 0 0 9999px rgb(15 23 42 / 0.55)' }}
        />
      )}
      <div
        ref={setCardEl}
        tabIndex={-1}
        className="absolute w-[min(22rem,calc(100vw-1.5rem))] rounded-2xl bg-white p-5 shadow-2xl outline-none ring-1 ring-slate-200 transition-[top,left] duration-200"
        style={cardPos ?? { visibility: 'hidden', top: 0, left: 0 }}
      >
        <div className="flex items-start justify-between gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <step.icon className="size-5" />
          </span>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close tour">
            <X className="size-4" />
          </button>
        </div>
        <h2 className="mt-3 text-base font-semibold text-slate-900">{step.title}</h2>
        <div className="mt-1 text-sm leading-relaxed text-slate-600">{step.body}</div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex gap-1" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {steps.map((s, i) => (
              <button
                key={s.title}
                type="button"
                onClick={() => setIndex(i)}
                className={cx('h-1.5 rounded-full transition-all', i === index ? 'w-4 bg-brand-600' : 'w-1.5 bg-slate-300 hover:bg-slate-400')}
                aria-label={`Go to step ${i + 1}`}
              />
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            {index === 0 ? (
              <button type="button" onClick={onClose} className="rounded-lg px-2.5 py-1.5 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-700">
                Skip tour
              </button>
            ) : (
              <button type="button" onClick={back} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm text-slate-600 hover:bg-slate-100" aria-label="Back">
                <ArrowLeft className="size-4" /> Back
              </button>
            )}
            <button
              type="button"
              onClick={next}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-brand-700"
            >
              {last ? (
                <>
                  <Check className="size-4" /> Get started
                </>
              ) : index === 0 ? (
                <>
                  Show me around <ArrowRight className="size-4" />
                </>
              ) : (
                <>
                  Next <ArrowRight className="size-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
