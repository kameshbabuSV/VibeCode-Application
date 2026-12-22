import { cx } from './ui'

/** The LivSync mark: a roof over a sync arrow and a tick (public/icon.svg, also the app icon). */
export function BrandMark({ className }: { className?: string }) {
  return <img src="/icon.svg" alt="" aria-hidden className={cx('shrink-0 rounded-[22%]', className)} />
}

/** "LivSync" with "Sync" in the accent colour. `onDark` for the navy sidebar and panels. */
export function Wordmark({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  return (
    <span className={cx('font-bold tracking-tight', onDark ? 'text-white' : 'text-navy-900', className)}>
      Liv<span className={onDark ? 'text-sky-300' : 'text-brand-600'}>Sync</span>
    </span>
  )
}
