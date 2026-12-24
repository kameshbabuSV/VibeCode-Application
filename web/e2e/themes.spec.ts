import { expect, test, type Page } from '@playwright/test'
import { isPhone, openPage, signIn, skipTour } from './helpers'

async function switchTo(page: Page, from: string, to: string, pin: string, firstTime = false) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: new RegExp(`${from} (Admin|Member)$`) }).last().click()
  await page.getByRole('button', { name: 'Switch profile' }).click()
  // The profile picker looks the same for everyone, whatever the last person chose.
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'ocean')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.getByRole('button', { name: new RegExp(to) }).first().click()
  if (firstTime) {
    await page.getByLabel('PIN', { exact: true }).fill(pin)
    await page.getByLabel('Confirm PIN').fill(pin)
    await page.getByRole('button', { name: 'Save PIN and continue' }).click()
    await skipTour(page)
  } else {
    await page.keyboard.type(pin)
  }
  await expect(page.getByRole('heading', { name: new RegExp(`Good (morning|afternoon|evening), ${to}`) })).toBeVisible()
}

test('each person has their own theme, and it comes back when they open their profile', async ({ page }) => {
  const html = page.locator('html')
  await signIn(page)
  await openPage(page, 'Settings')
  const themes = page.getByRole('radiogroup', { name: 'Colour theme' })
  await expect(themes.getByRole('radio', { name: 'Ocean' })).toHaveAttribute('aria-checked', 'true')

  await themes.getByRole('radio', { name: 'Forest' }).click()
  await expect(themes.getByRole('radio', { name: 'Forest' })).toHaveAttribute('aria-checked', 'true')
  await expect(html).toHaveAttribute('data-palette', 'forest')
  // The accent really changed: buttons use Forest's green.
  expect(await html.evaluate((el) => getComputedStyle(el).getPropertyValue('--color-brand-600').trim())).toBe('#047857')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0f3b2e')

  // A light theme gives a pale menu.
  await themes.getByRole('radio', { name: 'Cloud' }).click()
  const menu = page.locator('.keep-colors').first()
  if (await menu.isVisible()) await expect(menu).toHaveCSS('background-color', 'rgb(234, 243, 250)')
  await themes.getByRole('radio', { name: 'Forest' }).click()
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(html).toHaveClass(/dark/)

  // Lekhaa, on the same device, keeps her own look: the defaults until she picks one.
  await switchTo(page, 'Kamesh', 'Lekhaa', '4321', true)
  await expect(html).toHaveAttribute('data-palette', 'ocean')
  await expect(html).not.toHaveClass(/dark/)
  await openPage(page, 'Settings')
  await page.getByRole('radiogroup', { name: 'Colour theme' }).getByRole('radio', { name: 'Sand' }).click()
  await expect(html).toHaveAttribute('data-palette', 'sand')

  // Back to Kamesh: his theme returns, and it survives a reload.
  await switchTo(page, 'Lekhaa', 'Kamesh', '1234')
  await expect(html).toHaveAttribute('data-palette', 'forest')
  await expect(html).toHaveClass(/dark/)
  await page.reload()
  await expect(html).toHaveAttribute('data-palette', 'forest')

  // Signing out: the sign-in page is back to the default look too.
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: /Kamesh (Admin|Member)$/ }).last().click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Username')).toBeVisible()
  await expect(html).toHaveAttribute('data-palette', 'ocean')
  await expect(html).not.toHaveClass(/dark/)
})
