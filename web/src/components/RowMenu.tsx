import { MoreHorizontal, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cx } from './ui'

export interface RowMenuItem {
  label: string
  icon?: LucideIcon
  onClick: () => void
  disabled?: boolean
  /** Shown as a tooltip, e.g. why an item is disabled. */
  title?: string
  danger?: boolean
  /** Draw a divider above this item. */
  separated?: boolean
}

/**
 * "⋯" menu for a row's secondary actions. Keep the row's main action (Pay,
 * Renewed…) as a visible button and put the rest here. The menu is rendered in
 * a portal with fixed positioning so scrolling tables don't clip it.
 */
export function RowMenu({ items, label = 'More actions' }: { items: (RowMenuItem | false | null | undefined)[]; label?: string }) {
  const list = items.filter(Boolean) as RowMenuItem[]
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number }>({ right: 0 })
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  // Sits under the button (or above it near the bottom of the screen). Returns false once the button is off screen.
  const place = useCallback(() => {
    if (!button.current) return false
    const r = button.current.getBoundingClientRect()
    if (r.bottom < 0 || r.top > window.innerHeight) return false
    const right = window.innerWidth - r.right
    const estimated = list.length * 36 + 12
    setPos(r.bottom + estimated > window.innerHeight - 8 ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right })
    return true
  }, [list.length])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close()
        button.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    // Scrolling (a phone's page may still be gliding when ⋯ is tapped) or the address bar sliding
    // moves the menu with its button; it only closes once the button has left the screen.
    const follow = (e: Event) => {
      if (e.target instanceof Node && menu.current?.contains(e.target)) return
      if (!place()) close()
    }
    window.addEventListener('scroll', follow, true)
    window.addEventListener('resize', follow)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', follow)
    }
  }, [open, place])

  if (!list.length) return null

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cx('rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900', open && 'bg-slate-100 text-slate-900')}
      >
        <MoreHorizontal className="size-4" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            style={{ position: 'fixed', top: pos.top, bottom: pos.bottom, right: pos.right }}
            className="z-50 min-w-44 rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-200"
          >
            {list.map((item) => (
              <div key={item.label}>
                {item.separated && <div className="my-1 border-t border-slate-100" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  title={item.title}
                  onClick={() => {
                    setOpen(false)
                    item.onClick()
                  }}
                  className={cx(
                    'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50',
                    item.danger ? 'text-rose-600 enabled:hover:bg-rose-50' : 'text-slate-700 enabled:hover:bg-slate-50',
                  )}
                >
                  {item.icon && <item.icon className="size-4 shrink-0 opacity-70" />}
                  {item.label}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
