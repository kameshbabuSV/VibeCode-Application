import { expect, test, type Page } from '@playwright/test'
import { openPage, signIn } from './helpers'

const tile = (page: Page) => page.locator('[data-tour="summary"] > div').filter({ hasText: 'Left this month' })
const leftText = (page: Page) => tile(page).locator('p.tabular').innerText()
const leftValue = async (page: Page) => {
  const t = await leftText(page)
  return (t.includes('−') ? -1 : 1) * Number(t.replace(/\D/g, ''))
}

test('left this month: real cash, unchanged by paying a bill, raised by income', async ({ page }) => {
  await signIn(page)
  await expect(tile(page)).toBeVisible()
  await page.screenshot({ path: 'test-results/left-this-month.png' })
  const before = await leftValue(page)
  const tileText = await tile(page).innerText()
  expect(tileText).toMatch(/more due by \d+ \w+/)

  // The card below spells out the same sum.
  await expect(page.getByText('Already paid (bills, subscriptions, savings, vehicles)')).toBeVisible()
  await expect(page.getByText(/^Still due by /)).toBeVisible()
  const amount = (await leftText(page)).replace('− ', '')
  await expect(page.locator('dl').getByText(/^(Left|Short) this month$/).locator('..')).toContainText(amount)

  // Paying a bill moves money from "still due" to "already paid": what's left stays the same.
  const due = page.getByText(/^Still due by /).locator('..')
  const dueBefore = await due.innerText()
  await openPage(page, 'Bills & Payments')
  // The electricity bill is overdue in the demo, so it's in "still due".
  await page.getByRole('link', { name: 'Electricity' }).first().click()
  await page.getByRole('button', { name: /Mark paid|Pay remaining/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Mark as paid' }).click()
  await expect(dialog).toHaveCount(0)
  await openPage(page, 'Dashboard')
  await expect(due).not.toHaveText(dueBefore)
  expect(await leftValue(page)).toBe(before)

  // Money coming in raises it.
  await openPage(page, 'Income')
  await page.getByRole('button', { name: 'Add income' }).first().click()
  const add = page.getByRole('dialog', { name: 'Add income' })
  await add.getByLabel('From').fill('Diwali bonus')
  await add.getByLabel('Amount').fill('25000')
  await add.getByRole('button', { name: 'Add income' }).click()
  await openPage(page, 'Dashboard')
  await expect.poll(() => leftValue(page)).toBe(before + 25000)
})
