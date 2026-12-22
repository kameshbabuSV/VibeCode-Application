import { ChevronDown, Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from './ui'

export interface ExportOption {
  label: string
  /** e.g. "12 rows" */
  hint?: string
  run: () => void
}

/** "Export" button: downloads directly with one option, or opens a small menu of CSV exports. */
export function ExportMenu({ options, label = 'Export' }: { options: ExportOption[]; label?: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (options.length === 1)
    return (
      <Button variant="secondary" icon={Download} onClick={options[0].run}>
        {label}
      </Button>
    )

  return (
    <div ref={box} className="relative">
      <Button variant="secondary" icon={Download} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {label}
        <ChevronDown className="-mr-1 size-4 opacity-60" />
      </Button>
      {open && (
        <div role="menu" className="absolute left-0 z-30 mt-1.5 w-60 sm:left-auto sm:right-0 rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-200">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">Download as CSV</p>
          {options.map((o) => (
            <button
              key={o.label}
              type="button"
              role="menuitem"
              onClick={() => {
                o.run()
                setOpen(false)
              }}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
            >
              {o.label}
              {o.hint && <span className="text-xs text-slate-400">{o.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
