import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

// Sending needs the API and a real account; demo mode covers each person's reminder choices.

test('the admin sets the household reminder time and each person their email summary', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Your reminders' })).toBeVisible()
  const card = page.getByRole('main')
  await expect(card.getByText('Available when you sign in with your KleanAspect account')).toBeVisible()
  // Showing amounts is a choice for each phone, so it only appears once this phone gets reminders.
  await expect(card.getByRole('switch', { name: 'Show amounts on this phone' })).toHaveCount(0)

  const time = card.getByLabel('Reminder time')
  await expect(time).toHaveValue('09:00')
  await time.fill('07:30')
  await card.getByLabel(/^Email summary/).selectOption('daily')

  // Saved: still there after leaving the page.
  await openPage(page, 'Dashboard')
  await openPage(page, 'Settings')
  const again = page.getByRole('main')
  await expect(again.getByLabel('Reminder time')).toHaveValue('07:30')
  await expect(again.getByText(/each item once, at 07:30/)).toBeVisible()
  await expect(again.getByLabel(/^Email summary/)).toHaveValue('daily')
})

test('the dashboard doesn’t offer phone reminders in demo mode, which can’t send them', async ({ page }) => {
  await signIn(page)
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Kamesh/ })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Phone reminders' })).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Get reminders on this phone?' })).toHaveCount(0)
})
