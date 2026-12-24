import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('a bill can notify at its own time, or go back to the household time', async ({ page }) => {
  await signIn(page)
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Search bills, documents, payments…').fill('broad')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Broadband' })).toBeVisible()
  await expect(page.getByText('Notifies at the household’s reminder time.')).toBeVisible()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Edit Broadband' })
  const time = dialog.getByLabel('Notification time')
  await expect(time).toHaveValue('09:00')
  await expect(dialog.getByText('The household’s reminder time (Settings → Household reminders).')).toBeVisible()
  await time.fill('07:30')
  await expect(dialog.getByText('Phones hear about this bill at 07:30, within 5 minutes.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Notifies at 07:30.')).toBeVisible()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Edit Broadband' })
  await expect(dialog.getByLabel('Notification time')).toHaveValue('07:30')
  await dialog.getByRole('button', { name: 'Use the household time' }).click()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Notifies at the household’s reminder time.')).toBeVisible()
})
