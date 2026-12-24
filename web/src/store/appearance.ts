import { useEffect } from 'react'
import { defaultAppearance, forgetAppearance, rememberAppearance, type Appearance } from '../lib/appearance'
import { useCurrentUser, useStore } from './AppStore'

/** The open profile's look and a setter that saves it on the profile (synced to their other devices). */
export function useAppearance(): [Appearance, (a: Appearance) => void] {
  const { setAppearance } = useStore()
  const user = useCurrentUser()
  return [user?.appearance ?? defaultAppearance, setAppearance]
}

/**
 * Applies the open profile's look whenever it changes (on opening it, or when another device changed it),
 * and goes back to the default look when the profile closes, so the sign-in and profile screens are the
 * same for everyone.
 */
export function useFollowAppearance() {
  const [a] = useAppearance()
  const { theme, textSize, palette } = a
  useEffect(() => rememberAppearance({ theme, textSize, palette }), [theme, textSize, palette])
  useEffect(() => forgetAppearance, [])
}
