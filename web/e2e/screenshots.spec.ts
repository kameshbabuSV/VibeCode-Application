import { test } from '@playwright/test'
import { openPage, signIn } from './helpers'

// Not part of `npm run test:e2e`: `npm run screenshots` saves a picture of every page (light and dark).

const pages = ['Dashboard', 'Bills & Payments', 'Subscription Tracker', 'UPI Payments', 'Household', 'Vehicle Companion', 'Savings Commitments', 'Calendar', 'Documents', 'Reminders', 'Activity', 'Settings']

for (const theme of ['light', 'dark'] as const) {
  test(`every page (${theme})`, async ({ page }, info) => {
    test.setTimeout(120_000)
    await signIn(page)
    if (theme === 'dark') {
      await page.evaluate(() => localStorage.setItem('life-maintenance:appearance', JSON.stringify({ theme: 'dark', textSize: 'normal' })))
      await page.reload()
    }
    for (const name of pages) {
      await openPage(page, name)
      await page.waitForTimeout(300)
      const file = `${info.project.name}-${theme}-${name.toLowerCase().replace(/[^a-z]+/g, '-')}.png`
      await page.screenshot({ path: `e2e/screenshots/${file}`, fullPage: true })
    }
  })
}
