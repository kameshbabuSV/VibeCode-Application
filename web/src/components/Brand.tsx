import { cx } from './ui'

/** The KleanAspect mark: four tiles under a roof — every aspect of the home in one place (public/icon.svg, also the app icon). */
export function BrandMark({ className }: { className?: string }) {
  return <img src="/icon.svg" alt="" aria-hidden className={cx('shrink-0 rounded-[22%]', className)} />
}

/** "KleanAspect" with "Aspect" in the accent colour. `onDark` for the navy sidebar and panels. */
export function Wordmark({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  return (
    <span className={cx('font-bold tracking-tight', onDark ? 'text-white' : 'text-navy-900', className)}>
      Klean<span className={onDark ? 'text-brand-300' : 'text-brand-600'}>Aspect</span>
    </span>
  )
}
