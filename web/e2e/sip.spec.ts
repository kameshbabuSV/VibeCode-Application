import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

test('a weekly SIP without auto-debit shows its schedule and missed instalments can be recorded together', async ({ page }) => {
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
  await dialog.getByRole('switch', { name: /Auto-debit/ }).click()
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

test('an auto-debit SIP records its instalments by itself, and extra money goes in as a top-up', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Savings')
  await page.getByRole('button', { name: 'Add SIP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a SIP' })
  await dialog.getByLabel('Fund / scheme').fill('Auto Midcap')
  await dialog.getByLabel('How often').selectOption('weekly')
  await dialog.getByLabel('SIP amount (each instalment)').fill('500')
  // First instalment today: recorded as soon as the SIP is added.
  await dialog.getByLabel('First instalment').fill(iso(new Date()))
  await expect(dialog.getByRole('switch', { name: /Auto-debit/ })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('button', { name: 'Add SIP' }).click()

  const card = page.getByRole('button', { name: /Auto Midcap/ }).first()
  await expect(card).toContainText('· 1 instalment')
  await card.click()
  const main = page.getByRole('main')
  await expect(main.getByText('· auto-debit', { exact: true })).toBeVisible()
  // No current value entered yet: no empty value or gain figures.
  await expect(main.getByText('Gain / loss')).toHaveCount(0)
  await expect(main.getByText('Current value', { exact: true })).toHaveCount(0)
  await expect(main.getByText('Per month', { exact: true })).toBeVisible()

  // A manual entry on an auto-debit SIP starts as a top-up.
  await main.getByRole('button', { name: 'Add instalment' }).first().click()
  const update = page.getByRole('dialog', { name: 'Update Auto Midcap' })
  await expect(update.getByLabel('Type')).toHaveValue('top-up')
  await update.getByLabel('Amount').fill('2000')
  await update.getByRole('button', { name: 'Add top-up' }).click()
  await expect(main.getByText('Top-up', { exact: true })).toBeVisible()
  await expect(card).toContainText('₹2,500')
  await expect(card).toContainText('· 1 instalment')

  // A debit that bounced can be taken off; it isn't recorded again.
  const autoRow = page.getByRole('listitem').filter({ hasText: '· auto-debit' })
  await autoRow.getByRole('button', { name: /Actions for the entry on/ }).click()
  await page.getByRole('menuitem', { name: 'Remove entry' }).click()
  await page.getByRole('dialog', { name: 'Remove this entry?' }).getByRole('button', { name: 'Remove entry' }).click()
  await expect(card).toContainText('· 0 instalments')
  await expect(card).toContainText('₹2,000')
  await openPage(page, 'Dashboard')
  await openPage(page, 'Savings')
  await expect(page.getByRole('button', { name: /Auto Midcap/ }).first()).toContainText('· 0 instalments')
})
