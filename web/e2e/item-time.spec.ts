import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

test('subscriptions can notify at their own time, and private ones say phones won’t get them', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Subscription Tracker')
  await page.getByRole('button', { name: 'Add subscription' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Add a subscription' })
  await dialog.getByLabel('Name').fill('Cloud storage')
  await dialog.getByLabel('Price per cycle').fill('130')
  const time = dialog.getByLabel('Notification time')
  await expect(time).toHaveValue('09:00')
  await expect(dialog.getByText('The household’s reminder time (Settings → Household reminders).')).toBeVisible()
  await time.fill('20:00')
  await expect(dialog.getByText('Phones hear about this subscription at 20:00, within 5 minutes.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Add subscription' }).click()
  await expect(dialog).toHaveCount(0)

  await page.getByText('Cloud storage').first().click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Edit Cloud storage' })
  await expect(edit.getByLabel('Notification time')).toHaveValue('20:00')
  await edit.getByRole('checkbox', { name: /^Private/ }).check()
  await expect(edit.getByText('Private items aren’t sent to phones, so this time isn’t used while it’s private.')).toBeVisible()
})
