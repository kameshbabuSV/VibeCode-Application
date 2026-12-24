import { expect, test, type Page } from '@playwright/test'
import { isPhone, openPage, signIn, skipTour } from './helpers'

async function switchProfile(page: Page, name: string) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: new RegExp(`${name} (Admin|Member)$`) }).last().click()
  await page.getByRole('button', { name: 'Switch profile' }).click()
}

test('a new profile starts on the dashboard; the same profile comes back to its page', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Bills & Payments')
  await expect(page.getByRole('heading', { name: 'Bills & Payments' })).toBeVisible()

  // Kamesh was on Bills; a new profile made from the picker starts on the dashboard.
  await switchProfile(page, 'Kamesh')
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByLabel('Your name').fill('Ravi')
  await page.getByLabel('PIN', { exact: true }).fill('1357')
  await page.getByLabel('Confirm PIN').fill('1357')
  await page.getByRole('button', { name: 'Create profile' }).click()
  await skipTour(page)
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Ravi/ })).toBeVisible()
  await expect(page).toHaveURL(/\/$/)

  // Ravi goes to Settings, switches, and opens Ravi again: still on Settings (like after the 5-minute lock).
  await openPage(page, 'Settings')
  await switchProfile(page, 'Ravi')
  await page.getByRole('button', { name: /Ravi/ }).first().click()
  await page.keyboard.type('1357')
  await expect(page).toHaveURL(/\/settings$/)

  // Opening someone else's profile starts on the dashboard.
  await switchProfile(page, 'Ravi')
  await page.getByRole('button', { name: /Kamesh/ }).first().click()
  await page.keyboard.type('1234')
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Kamesh/ })).toBeVisible()
})

test('a new member’s setup checklist counts only their own bills', async ({ page }) => {
  await signIn(page)
  await switchProfile(page, 'Kamesh')
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByLabel('Your name').fill('Ravi')
  await page.getByLabel('PIN', { exact: true }).fill('1357')
  await page.getByLabel('Confirm PIN').fill('1357')
  await page.getByRole('button', { name: 'Create profile' }).click()
  await skipTour(page)

  // The household's bills are Kamesh's and Lekhaa's: Ravi's checklist isn't ticked by them.
  await expect(page.getByText(/0 of 3 done/)).toBeVisible()
  await expect(page.getByText('Shared ones are already here. Add the ones you pay: mobile, card, EMIs…')).toBeVisible()
  await page.getByText('Add your regular bills').click()
  const dialog = page.getByRole('dialog', { name: 'Add your regular bills' })
  const mobile = dialog.getByRole('listitem').filter({ hasText: 'Mobile recharge' })
  await expect(mobile.getByText('Kamesh has one — add yours if it’s separate')).toBeVisible()
  await mobile.locator('input[type=checkbox]').check()
  await dialog.getByLabel('Mobile recharge amount').fill('299')
  await dialog.getByRole('button', { name: /Add 1 bill/ }).click()
  await expect(page.getByText(/1 of 3 done/)).toBeVisible()

  // Named after Ravi, so it isn't mixed up with Kamesh's.
  await openPage(page, 'Bills & Payments')
  await expect(page.getByRole('link', { name: 'Mobile recharge (Ravi)' }).first()).toBeVisible()
})

test('a bill the admin sets up for a new member doesn’t tick that member’s checklist', async ({ page }) => {
  await signIn(page)
  await switchProfile(page, 'Kamesh')
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByLabel('Your name').fill('Ravi')
  await page.getByLabel('PIN', { exact: true }).fill('1357')
  await page.getByLabel('Confirm PIN').fill('1357')
  await page.getByRole('button', { name: 'Create profile' }).click()
  await skipTour(page)

  // Back as Kamesh, hand Broadband to Ravi from the edit form.
  await switchProfile(page, 'Ravi')
  await page.getByRole('button', { name: /Kamesh/ }).first().click()
  await page.keyboard.type('1234')
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Kamesh/ })).toBeVisible()
  await openPage(page, 'Bills & Payments')
  await page.getByRole('button', { name: /^All bills \d/ }).click()
  await page.getByRole('link', { name: 'Broadband', exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Broadband' })
  await edit.getByLabel('Owner').selectOption({ label: 'Ravi' })
  await edit.getByRole('button', { name: 'Save changes' }).click()

  // Ravi owns it now, but didn't add it: their own setup is still open, with a note about it.
  await switchProfile(page, 'Kamesh')
  await page.getByRole('button', { name: /Ravi/ }).first().click()
  await page.keyboard.type('1357')
  await expect(page.getByText(/0 of 3 done/)).toBeVisible()
  await expect(page.getByText('Kamesh set up Broadband for you. Add any others you pay: mobile, card, EMIs…')).toBeVisible()
})
