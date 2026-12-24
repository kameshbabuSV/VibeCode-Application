import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('a bill can notify at its own time, or go back to each person’s usual time', async ({ page }) => {
  await signIn(page)
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Search bills, documents, payments…').fill('broad')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Broadband' })).toBeVisible()
  await expect(page.getByText('Notifies each person at their usual reminder time.')).toBeVisible()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  let dialog = page.getByRole('dialog', { name: 'Edit Broadband' })
  const time = dialog.getByLabel('Notification time')
  await expect(time).toHaveValue('09:00')
  await expect(dialog.getByText('Your usual time. Everyone gets this bill with their own reminders.')).toBeVisible()
  await time.fill('07:30')
  await expect(dialog.getByText('Everyone who gets this bill hears about it at 07:30, within 15 minutes.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Notifies everyone at 07:30.')).toBeVisible()

  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  dialog = page.getByRole('dialog', { name: 'Edit Broadband' })
  await expect(dialog.getByLabel('Notification time')).toHaveValue('07:30')
  await dialog.getByRole('button', { name: 'Use my usual time' }).click()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Notifies each person at their usual reminder time.')).toBeVisible()
})
