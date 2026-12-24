import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

test('a weekly SIP shows its schedule and missed instalments can be recorded together', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Savings')
  await page.getByRole('button', { name: 'Add SIP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a SIP' })
  await dialog.getByLabel('Fund / scheme').fill('Weekly Flexi Cap')
  await dialog.getByLabel('How often').selectOption('weekly')
  await dialog.getByLabel('SIP amount (each instalment)').fill('1000')
  await expect(dialog.getByText('About ₹4,333 a month.')).toBeVisible()
  // First instalment two weeks ago: three have fallen due, today included.
  const start = new Date()
  start.setDate(start.getDate() - 14)
  await dialog.getByLabel('First instalment').fill(iso(start))
  const weekday = start.toLocaleDateString('en-IN', { weekday: 'long' })
  await expect(dialog.getByText(`Debited every ${weekday}.`)).toBeVisible()
  await dialog.getByRole('button', { name: 'Add SIP' }).click()

  const card = page.getByRole('button', { name: /Weekly Flexi Cap/ }).first()
  await expect(card).toContainText(`₹1,000 every ${weekday} · 0 instalments`)
  await card.click()
  await page.getByRole('button', { name: 'Add instalment' }).first().click()
  const update = page.getByRole('dialog', { name: 'Update Weekly Flexi Cap' })
  await expect(update.getByText('3 instalments')).toBeVisible()
  await update.getByRole('button', { name: 'Record all · ₹3,000' }).click()
  await expect(card).toContainText('· 3 instalments')
})

test('a daily SIP runs on business days', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Savings')
  await page.getByRole('button', { name: 'Add SIP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a SIP' })
  await dialog.getByLabel('Fund / scheme').fill('Daily Liquid Fund')
  await dialog.getByLabel('How often').selectOption('daily')
  await dialog.getByLabel('SIP amount (each instalment)').fill('100')
  await expect(dialog.getByText('About ₹2,175 a month.')).toBeVisible()
  await expect(dialog.getByText('Debited every business day (Mon–Fri).')).toBeVisible()
  await dialog.getByRole('button', { name: 'Add SIP' }).click()
  await expect(page.getByRole('button', { name: /Daily Liquid Fund/ }).first()).toContainText('₹100 every business day')
})
