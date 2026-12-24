import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('income besides salaries: a one-off, a monthly one, and stopping it', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Income')
  await expect(page.getByRole('heading', { name: 'Income', exact: true })).toBeVisible()
  // Demo: rent every month (₹18,000) and a freelance payment this month (₹15,000) on top of ₹2,15,000 salaries.
  await expect(page.getByText('₹2,15,000 salaries + ₹33,000 other')).toBeVisible()

  await page.getByRole('button', { name: 'Add income' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add income' })
  await dialog.getByLabel('From').fill('Diwali bonus')
  await dialog.getByLabel('Amount').fill('25000')
  await dialog.getByRole('button', { name: 'Add income' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('₹2,15,000 salaries + ₹58,000 other')).toBeVisible()
  await expect(page.getByText('Diwali bonus')).toBeVisible()

  // The tenant moved out: the rent stops counting from this month.
  const rent = page.getByRole('listitem').filter({ hasText: 'Rent from the Anna Nagar flat' })
  await rent.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Stopped coming in' }).click()
  await expect(rent.getByText(/Stopped after/)).toBeVisible()
  await expect(page.getByText('₹2,15,000 salaries + ₹40,000 other')).toBeVisible()
})
