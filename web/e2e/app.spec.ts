import { expect, test, type Page } from '@playwright/test'
import { openPage, signIn, skipTour } from './helpers'

test.describe('demo household', () => {
test.beforeEach(async ({ page }) => {
  await signIn(page)
})

test('dashboard shows the money summary and the UPI match', async ({ page }) => {
  await expect(page.getByText('Money this month')).toBeVisible()
  await expect(page.getByText(/UPI payment.* look like bill payments/)).toBeVisible()
})

test('a UPI payment can be confirmed as the electricity bill payment', async ({ page }) => {
  await openPage(page, 'UPI Payments')
  await expect(page.getByText('→ Electricity')).toBeVisible()
  await page.getByRole('button', { name: 'Mark paid' }).first().click()
  await expect(page.getByText('→ Electricity')).toHaveCount(0)
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'Electricity' }).first().click()
  await page.getByRole('tab', { name: /Payment history/ }).or(page.getByRole('button', { name: /Payment history/ })).first().click()
  await expect(page.getByText(/UPI ref 635012345611/)).toBeVisible()
})

test('loan bill shows what is still owed', async ({ page }) => {
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'Car loan EMI' }).first().click()
  await expect(page.getByText('Still owed')).toBeVisible()
  await expect(page.getByText(/of 60$/)).toBeVisible()
})

test('paying a bill with a payee UPI ID offers the UPI app link', async ({ page }) => {
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'House rent' }).first().click()
  await page.getByRole('button', { name: /Mark paid|Pay remaining/ }).first().click()
  const link = page.getByRole('link', { name: /Pay ₹/ })
  await expect(link).toHaveAttribute('href', /^upi:\/\/pay\?pa=sharma\.landlord%40okhdfc&pn=House\+rent&am=15000\.00&cu=INR/)
})

test('budgets can be set and show progress', async ({ page }) => {
  await openPage(page, 'UPI Payments')
  await page.getByRole('button', { name: 'Edit' }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Monthly budgets')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save budgets' }).click()
  await expect(page.getByText('Budgets', { exact: true })).toBeVisible()
})

test('documents: add one with an expiry and see it in reminders', async ({ page }) => {
  await openPage(page, 'Documents')
  await page.getByRole('button', { name: 'Add document' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('Car insurance policy')
  await dialog.getByLabel('Type').selectOption('other')
  const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10)
  await dialog.getByLabel('Expires on (optional)').fill(soon)
  await dialog.getByRole('button', { name: 'Add document' }).click()
  await expect(page.getByText('Car insurance policy', { exact: true })).toBeVisible()
  await openPage(page, 'Calendar')
  await expect(page.getByText(/Car insurance policy expires/).first()).toBeAttached()
})

test('search finds a bill and opens it', async ({ page }) => {
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Search bills, documents, payments…').fill('broad')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/bills\//)
  await expect(page.getByRole('heading', { name: 'Broadband' })).toBeVisible()
})

test('calendar downloads an .ics file', async ({ page }) => {
  await openPage(page, 'Calendar')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Add to my calendar/ }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.ics$/)
  const text = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'))
  expect(text).toContain('BEGIN:VCALENDAR')
  expect(text).toContain('BEGIN:VALARM')
})

test('dark mode and large text are saved per device', async ({ page }) => {
  await openPage(page, 'Settings')
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await page.getByRole('button', { name: 'Large', exact: true }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('html')).toHaveClass(/text-large/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
})
})

async function newLogin(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Username').fill('new')
  await page.locator('input[autocomplete="current-password"]').fill('new')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByLabel('Your name').fill('Asha')
  await page.getByLabel('PIN', { exact: true }).fill('2468')
  await page.getByLabel('Confirm PIN').fill('2468')
  await page.getByRole('button', { name: 'Create profile' }).click()
}

test('a new household adds its bills one by one from a simple list', async ({ page }) => {
  await newLogin(page)
  // Nothing yet: the list comes first, and the tour waits for it.
  const starter = page.getByRole('region', { name: 'Add your monthly bills' })
  await expect(starter).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Product tour' })).toHaveCount(0)

  await starter.getByRole('button', { name: 'Add Rent' }).click()
  await expect(starter.getByLabel('Rent due day')).toHaveValue('5')
  await starter.getByLabel('Rent amount').fill('18000')
  await page.screenshot({ path: `e2e/screenshots/starter-${test.info().project.name}.png` })
  await starter.getByRole('button', { name: 'Save' }).click()
  await expect(starter.getByText('₹18,000 · added')).toBeVisible()

  // The list stays open for the next one.
  await starter.getByRole('button', { name: 'Add Electricity' }).click()
  await starter.getByRole('button', { name: 'Save' }).click()
  await expect(starter.getByText('Enter the usual amount (a rough figure is fine).')).toBeVisible()
  await starter.getByLabel('Electricity amount').fill('2400')
  await starter.getByLabel('Electricity amount').press('Enter')
  await expect(starter.getByText('2 bills added')).toBeVisible()

  await starter.getByRole('button', { name: 'Show more bills' }).click()
  await expect(starter.getByRole('button', { name: 'Add Loan EMI' })).toBeVisible()

  await page.getByRole('button', { name: 'Done' }).click()
  await skipTour(page)
  await expect(starter).toHaveCount(0)
  await openPage(page, 'Bills & Payments')
  await expect(page.getByRole('link', { name: 'Rent' }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Electricity' }).first()).toBeVisible()
})

test('the starter card can be skipped, and the detailed form still works', async ({ page }) => {
  await newLogin(page)
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await skipTour(page)
  await expect(page.getByText('Add your regular bills')).toBeVisible()
  await expect(page.getByText(/0 of 3 done/)).toBeVisible()
  await expect(page.getByText('Optional — whenever you need them')).toBeVisible()
  await page.screenshot({ path: `e2e/screenshots/quickstart-${test.info().project.name}.png` })
  await page.getByText('Add your regular bills').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('label', { hasText: 'Rent' }).first().locator('input[type=checkbox]').check()
  await dialog.getByLabel('Rent amount').fill('18000')
  await dialog.getByRole('button', { name: /Add 1 bill/ }).click()
  await openPage(page, 'Bills & Payments')
  await expect(page.getByRole('link', { name: 'Rent' }).first()).toBeVisible()
})

test('the tour runs on the first visit, then only when asked', async ({ page }, info) => {
  await signIn(page, '1234', { keepTour: true })
  const tour = page.getByRole('dialog', { name: 'Product tour' })
  await expect(tour.getByRole('heading', { name: 'Welcome, Kamesh' })).toBeVisible()
  await tour.getByRole('button', { name: 'Show me around' }).click()
  const titles = ['Your money at a glance', 'What’s coming up', 'Add what you pay', 'Everything has its place', 'Find anything', 'Reminders', 'Your profile, your PIN', 'You’re all set']
  for (const [i, title] of titles.entries()) {
    await expect(tour.getByRole('heading', { name: title })).toBeVisible()
    // The card stays on screen.
    const box = (await tour.locator('[tabindex="-1"]').boundingBox())!
    const view = page.viewportSize()!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(view.width)
    expect(box.y + box.height).toBeLessThanOrEqual(view.height)
    await page.screenshot({ path: `e2e/screenshots/tour-${info.project.name}-${i + 2}.png` })
    if (i < titles.length - 1) await tour.getByRole('button', { name: 'Next' }).click()
  }
  await tour.getByRole('button', { name: 'Get started' }).click()
  await expect(tour).toHaveCount(0)

  // Seen: not shown again after a reload…
  await page.reload()
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Kamesh/ })).toBeVisible()
  await expect(tour).toHaveCount(0)
  // …but Settings can start it again.
  await openPage(page, 'Settings')
  await page.getByRole('button', { name: 'Take the tour' }).click()
  await expect(tour.getByRole('heading', { name: 'Welcome, Kamesh' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tour).toHaveCount(0)
})
