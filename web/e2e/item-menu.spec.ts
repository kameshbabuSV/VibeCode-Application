import { expect, test, type Page } from '@playwright/test'
import { openPage, signIn } from './helpers'

const menuFor = (page: Page, name: string) =>
  // The innermost box that holds both the item's link and its menu is its row.
  page
    .locator('div')
    .filter({ has: page.getByRole('link', { name, exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Item actions' }) })
    .last()
    .getByRole('button', { name: 'Item actions' })

test('an item can be edited, reassigned and handed over from wherever it shows', async ({ page }) => {
  await signIn(page)

  // Edit straight from the dashboard: a popup, no trip to Bills.
  await menuFor(page, 'Broadband').click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Broadband' })
  await expect(edit).toBeVisible()
  await expect(page).toHaveURL(/\/$/)
  // The owner sees who owns it, and can change it here too.
  await expect(edit.getByLabel('Owner')).toHaveValue('u_kamesh')
  await edit.getByRole('button', { name: 'Cancel' }).click()

  // Change who's responsible from the same menu.
  await menuFor(page, 'Broadband').click()
  await page.getByRole('menuitem', { name: 'Change responsible…' }).click()
  await page.getByRole('dialog', { name: 'Who’s responsible?' }).getByRole('button', { name: /Lekhaa/ }).click()
  await menuFor(page, 'Broadband').click()
  await page.getByRole('menuitem', { name: 'Change responsible…' }).click()
  await expect(page.getByRole('dialog', { name: 'Who’s responsible?' }).getByRole('button', { name: /Lekhaa/ }).locator('svg.lucide-check')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()

  // Hand it over: once Lekhaa owns it, Kamesh can't transfer it any more.
  await menuFor(page, 'Broadband').click()
  await page.getByRole('menuitem', { name: 'Transfer ownership…' }).click()
  await page.getByRole('dialog', { name: 'Transfer ownership to…' }).getByRole('button', { name: /Lekhaa/ }).click()
  await page.getByRole('button', { name: 'Transfer ownership' }).click()
  await menuFor(page, 'Broadband').click()
  await expect(page.getByRole('menuitem', { name: 'Transfer ownership…' })).toBeDisabled()
  await page.keyboard.press('Escape')

  // The Household list can edit too.
  await openPage(page, 'Household')
  const row = page.getByRole('row').filter({ hasText: 'House rent' }).first()
  await row.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit House rent' })).toBeVisible()
})
