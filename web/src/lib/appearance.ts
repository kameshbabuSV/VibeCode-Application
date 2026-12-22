import { useEffect, useState } from 'react'

// Theme and text size are per device (a phone may want large text, the laptop not), kept in localStorage.

export type Theme = 'light' | 'dark' | 'system'
export type TextSize = 'normal' | 'large'
export interface Appearance {
  theme: Theme
  textSize: TextSize
}

const KEY = 'life-maintenance:appearance'
const EVENT = 'life-maintenance:appearance'

export function readAppearance(): Appearance {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Appearance>
    return { theme: v.theme ?? 'light', textSize: v.textSize ?? 'normal' }
  } catch {
    return { theme: 'light', textSize: 'normal' }
  }
}

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false

export function applyAppearance(a = readAppearance()) {
  const root = document.documentElement
  root.classList.toggle('dark', a.theme === 'dark' || (a.theme === 'system' && systemDark()))
  root.classList.toggle('text-large', a.textSize === 'large')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.classList.contains('dark') ? '#0c1320' : '#16324f')
}

export function saveAppearance(a: Appearance) {
  localStorage.setItem(KEY, JSON.stringify(a))
  applyAppearance(a)
  window.dispatchEvent(new Event(EVENT))
}

/** Applies the saved appearance now and follows the system theme when set to "system". */
export function startAppearance() {
  applyAppearance()
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => applyAppearance())
}

export function useAppearance(): [Appearance, (a: Appearance) => void] {
  const [value, setValue] = useState(readAppearance)
  useEffect(() => {
    const on = () => setValue(readAppearance())
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return [value, saveAppearance]
}
