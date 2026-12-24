import type { ProfileAppearance } from '../types'

// Each person's look (light/dark, text size, colour theme) is saved on their profile and follows them
// to every device (store/appearance.ts). The sign-in and profile screens always use the default look,
// never the last person's. While a profile is open, this tab keeps a copy of its look so a reload
// starts in the right colours before the data has loaded; closing the profile forgets it.

export type Appearance = ProfileAppearance
export type Theme = Appearance['theme']
export type TextSize = Appearance['textSize']
/** The colour theme: accent, menu and a gentle tint of the greys. Works with light and dark. */
export type Palette = Appearance['palette']

export const defaultAppearance: Appearance = { theme: 'light', textSize: 'normal', palette: 'ocean' }

/**
 * The themes. `menu` says whether the side menu is dark or pale (in dark mode it is always dark);
 * `bar` is the phone's status-bar colour. The colours themselves live in index.css.
 */
export const palettes: { id: Palette; name: string; mood: string; menu: 'dark' | 'light'; bar: string }[] = [
  { id: 'ocean', name: 'Ocean', mood: 'Classic calm blue', menu: 'dark', bar: '#16324f' },
  { id: 'forest', name: 'Forest', mood: 'Fresh greens', menu: 'dark', bar: '#0f3b2e' },
  { id: 'sunset', name: 'Sunset', mood: 'Warm orange', menu: 'dark', bar: '#4a1d0c' },
  { id: 'grape', name: 'Grape', mood: 'Rich violet', menu: 'dark', bar: '#2e1065' },
  { id: 'blossom', name: 'Blossom', mood: 'Deep pink', menu: 'dark', bar: '#4c0d2c' },
  { id: 'cloud', name: 'Cloud', mood: 'Airy sky blue', menu: 'light', bar: '#eaf3fa' },
  { id: 'mint', name: 'Mint', mood: 'Cool teal', menu: 'light', bar: '#e9f6f3' },
  { id: 'lavender', name: 'Lavender', mood: 'Soft indigo', menu: 'light', bar: '#f0f0fa' },
  { id: 'sand', name: 'Sand', mood: 'Warm neutral, gold', menu: 'light', bar: '#f6f2e8' },
]
const isPalette = (v: unknown): v is Palette => palettes.some((p) => p.id === v)

const KEY = 'life-maintenance:appearance'

/** The open profile's look in this tab, or the default when no profile is open. */
export function readAppearance(): Appearance {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Partial<Appearance>
    return { theme: v.theme ?? 'light', textSize: v.textSize ?? 'normal', palette: isPalette(v.palette) ? v.palette : 'ocean' }
  } catch {
    return defaultAppearance
  }
}

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false

export function applyAppearance(a = readAppearance()) {
  const root = document.documentElement
  root.classList.toggle('dark', a.theme === 'dark' || (a.theme === 'system' && systemDark()))
  root.classList.toggle('text-large', a.textSize === 'large')
  root.dataset.palette = a.palette
  const bar = palettes.find((p) => p.id === a.palette)?.bar ?? '#16324f'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.classList.contains('dark') ? '#0c1320' : bar)
}

/** Applies the open profile's look and keeps it for this tab (a reload starts with it). */
export function rememberAppearance(a: Appearance) {
  sessionStorage.setItem(KEY, JSON.stringify(a))
  applyAppearance(a)
}

/** Back to the default look: a profile was closed (switch, lock or sign out). */
export function forgetAppearance() {
  sessionStorage.removeItem(KEY)
  applyAppearance(defaultAppearance)
}

/** Applies the open profile's look (or the default) now and follows the system theme when set to "same as device". */
export function startAppearance() {
  applyAppearance()
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => applyAppearance())
}
