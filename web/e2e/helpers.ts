import { expect, type Page } from '@playwright/test'

/** Signs in to the demo (admin/admin), opens Kamesh's profile and sets its PIN on first use. Skips the tour unless asked. */
export async function signIn(page: Page, pin = '1234', { keepTour = false } = {}) {
  await page.goto('/login')
  await page.getByLabel('Username').fill('admin')
  await page.locator('input[autocomplete="current-password"]').fill('admin')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: /Kamesh/ }).click()
  await page.getByLabel('PIN', { exact: true }).fill(pin)
  await page.getByLabel('Confirm PIN').fill(pin)
  await page.getByRole('button', { name: 'Save PIN and continue' }).click()
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Kamesh/ })).toBeVisible()
  if (!keepTour) await skipTour(page)
}

export async function skipTour(page: Page) {
  await page.getByRole('dialog', { name: 'Product tour' }).getByRole('button', { name: 'Skip tour' }).click()
  await expect(page.getByRole('dialog', { name: 'Product tour' })).toHaveCount(0)
}

/** Goes to a page through the menu (the drawer on phones). */
export async function openPage(page: Page, name: string) {
  const menu = page.getByRole('button', { name: 'Open menu' })
  if (await menu.isVisible()) await menu.click()
  const label = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
  await page.getByRole('navigation').getByRole('link', { name: label }).first().click()
}

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1000) < 1024
