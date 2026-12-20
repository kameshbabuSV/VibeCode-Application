import type { CurrencyCode } from '../types'

export interface CurrencyInfo {
  code: CurrencyCode
  name: string
  symbol: string
  /** Time zones where this currency is used, most likely first. The first is the default. */
  timezones: { id: string; label: string }[]
}

export const currencies: CurrencyInfo[] = [
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', timezones: [{ id: 'Asia/Kolkata', label: 'India (IST, UTC+5:30)' }] },
  {
    code: 'USD',
    name: 'US Dollar',
    symbol: '$',
    timezones: [
      { id: 'America/New_York', label: 'Eastern (New York)' },
      { id: 'America/Chicago', label: 'Central (Chicago)' },
      { id: 'America/Denver', label: 'Mountain (Denver)' },
      { id: 'America/Los_Angeles', label: 'Pacific (Los Angeles)' },
    ],
  },
  {
    code: 'EUR',
    name: 'Euro',
    symbol: '€',
    timezones: [
      { id: 'Europe/Berlin', label: 'Central Europe (Berlin, Paris)' },
      { id: 'Europe/Dublin', label: 'Ireland (Dublin)' },
      { id: 'Europe/Helsinki', label: 'Eastern Europe (Helsinki)' },
    ],
  },
  { code: 'GBP', name: 'British Pound', symbol: '£', timezones: [{ id: 'Europe/London', label: 'United Kingdom (London)' }] },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', timezones: [{ id: 'Asia/Dubai', label: 'UAE (Dubai, UTC+4)' }] },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', timezones: [{ id: 'Asia/Singapore', label: 'Singapore (UTC+8)' }] },
  {
    code: 'AUD',
    name: 'Australian Dollar',
    symbol: 'A$',
    timezones: [
      { id: 'Australia/Sydney', label: 'Sydney, Melbourne' },
      { id: 'Australia/Brisbane', label: 'Brisbane' },
      { id: 'Australia/Perth', label: 'Perth' },
    ],
  },
  {
    code: 'CAD',
    name: 'Canadian Dollar',
    symbol: 'C$',
    timezones: [
      { id: 'America/Toronto', label: 'Eastern (Toronto)' },
      { id: 'America/Vancouver', label: 'Pacific (Vancouver)' },
    ],
  },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', timezones: [{ id: 'Asia/Tokyo', label: 'Japan (Tokyo, UTC+9)' }] },
]

export function currencyInfo(code: CurrencyCode): CurrencyInfo {
  return currencies.find((c) => c.code === code) ?? currencies[0]
}

/** The default time zone for a currency. */
export function timezoneForCurrency(code: CurrencyCode): string {
  return currencyInfo(code).timezones[0].id
}

/** Guess a currency from the browser's time zone, so the wizard starts on a sensible choice. */
export function guessCurrency(): CurrencyCode {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return currencies.find((c) => c.timezones.some((t) => t.id === tz))?.code ?? 'INR'
  } catch {
    return 'INR'
  }
}

export const allTimezones = currencies.flatMap((c) => c.timezones).filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i)

export const avatarChoices = ['😀', '😎', '🧑‍💻', '👩', '👨', '👵', '👴', '🧒', '🦁', '🐼', '🦊', '🌻']
export const avatarColors = ['bg-sky-600', 'bg-rose-500', 'bg-amber-500', 'bg-emerald-600', 'bg-violet-600', 'bg-teal-600', 'bg-orange-500', 'bg-slate-600']
export const relationships = ['Spouse', 'Partner', 'Parent', 'Child', 'Sibling', 'Roommate', 'Other']
