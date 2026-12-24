import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('a ₹0 period shows in Paid without crashing the page', async ({ page }) => {
  const crashes: string[] = []
  page.on('pageerror', (e) => crashes.push(e.message))
  await signIn(page)

  // A period with nothing to pay counts as paid even though no payment was ever recorded.
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith('life-maintenance:mock-data:'))) {
      const data = JSON.parse(localStorage.getItem(key)!)
      const paidIds = new Set(data.payments.map((p: { occurrenceId?: string }) => p.occurrenceId))
      const occ = data.occurrences.find((o: { id: string; billId: string }) => o.billId === 'b_net' && !paidIds.has(o.id))
      if (occ) occ.amountDue = 0
      localStorage.setItem(key, JSON.stringify(data))
    }
  })
  await page.goto('/bills')
  const pin = page.getByLabel('PIN', { exact: true })
  if (await pin.isVisible().catch(() => false)) {
    await pin.fill('1234')
    await page.keyboard.press('Enter')
  }

  await page.getByRole('button', { name: /^Paid \d/ }).click()
  const row = page.getByRole('row').filter({ hasText: 'Nothing to pay' })
  await expect(row).toContainText('Broadband')
  await expect(page.getByRole('row').filter({ hasText: 'Credit card bill' }).first()).toContainText(/Paid \d/)
  expect(crashes).toEqual([])
})
