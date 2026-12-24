import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

// Sending needs the API and a real account; demo mode covers each person's reminder choices.

test('each person sets their reminder time, lock-screen amounts and email summary', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Your reminders' })).toBeVisible()
  const card = page.getByRole('main')
  await expect(card.getByText('Available when you sign in with your KleanAspect account')).toBeVisible()

  const time = card.getByLabel('Reminder time')
  await expect(time).toHaveValue('09:00')
  await time.fill('07:30')
  await card.getByRole('switch', { name: 'Show amounts in notifications' }).click()
  await card.getByLabel(/^Email summary/).selectOption('daily')

  // Saved with the profile: still there after leaving the page.
  await openPage(page, 'Dashboard')
  await openPage(page, 'Settings')
  const again = page.getByRole('main')
  await expect(again.getByLabel('Reminder time')).toHaveValue('07:30')
  await expect(again.getByRole('switch', { name: 'Show amounts in notifications' })).toHaveAttribute('aria-checked', 'false')
  await expect(again.getByLabel(/^Email summary/)).toHaveValue('daily')
})
