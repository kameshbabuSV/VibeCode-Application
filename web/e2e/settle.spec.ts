import { expect, test, type Locator, type Page } from '@playwright/test'
import { openPage, signIn } from './helpers'

// Demo household: Kamesh (signed in) and Lekhaa. Lekhaa is responsible for the electricity bill;
// the demo has a bus fare Lekhaa paid for Kamesh, groceries Kamesh paid for her and ₹1,000 she paid back.

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const row = (scope: Page | Locator, text: string) => scope.getByRole('listitem').filter({ hasText: text }).first()

test('paying a bill another member is responsible for records that they owe the payer', async ({ page }) => {
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'Electricity' }).first().click()
  await page.getByRole('button', { name: /Mark paid|Pay remaining/ }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Amount paid').fill('2300')
  // Kamesh is paying, Lekhaa is responsible: she is pre-filled as owing him.
  await expect(dialog.getByRole('combobox', { name: 'On behalf of' })).toHaveValue('u_lekhaa')
  await expect(dialog.getByText('Lekhaa is responsible for this bill.')).toBeVisible()
  await expect(dialog.getByText(/Saving records that Lekhaa owes you ₹2,300/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Mark as paid' }).click()

  await openPage(page, 'Settle up')
  const electricity = row(page.getByRole('main'), 'Electricity')
  await expect(electricity).toContainText('Bill payment')
  await expect(electricity).toContainText('₹2,300')
})

test('paying your own bill owes nobody', async ({ page }) => {
  await openPage(page, 'Bills & Payments')
  await page.getByRole('link', { name: 'House rent' }).first().click()
  await page.getByRole('button', { name: /Mark paid|Pay remaining/ }).first().click()
  await expect(page.getByRole('dialog').getByRole('combobox', { name: 'On behalf of' })).toHaveValue('')
})

test('paid on behalf, a query, then settling up', async ({ page }) => {
  await openPage(page, 'Settle up')
  const main = page.getByRole('main')
  await expect(main.getByText(/Lekhaa owes you/)).toBeVisible()

  // Kamesh paid for Lekhaa's movie tickets.
  await page.getByRole('button', { name: 'Paid on behalf' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('What was paid for').fill('Movie tickets')
  await form.getByLabel('Amount').fill('500')
  await form.getByRole('combobox', { name: 'Owed by' }).selectOption({ label: 'Lekhaa' })
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(row(main, 'Movie tickets')).toContainText('You paid for Lekhaa')

  // Kamesh owes for the bus fare but disagrees: it stops counting.
  await row(main, 'Bus tickets to Mysuru').getByRole('button', { name: 'Query' }).click()
  await page.getByRole('dialog').getByLabel('What’s wrong?').fill('I paid for my own ticket')
  await page.getByRole('dialog').getByRole('button', { name: 'Send query' }).click()
  await expect(row(main, 'Bus tickets to Mysuru')).toContainText('Queried')
  await expect(main.getByText(/queried entry isn’t counted/)).toBeVisible()

  // Lekhaa pays back everything: all settled.
  await main.getByRole('button', { name: 'Settle', exact: true }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Record payment' }).click()
  await expect(main.getByText('All settled. Nobody owes anyone.')).toBeVisible()
})

test('matching a UPI payment to a bill someone else is responsible for adds it to Settle up', async ({ page }) => {
  await openPage(page, 'UPI Payments')
  const card = page.getByRole('listitem').filter({ hasText: '→ Electricity' })
  await expect(card).toContainText('Lekhaa will owe you ₹2,140 (Settle up)')
  await card.getByRole('button', { name: 'Mark paid' }).click()

  await openPage(page, 'Settle up')
  await expect(row(page.getByRole('main'), 'Electricity')).toContainText('Bill payment')
})

const upiRow = async (page: Page, merchant: string, rowText: string = merchant) => {
  await openPage(page, 'UPI Payments')
  const main = page.getByRole('main')
  await main.getByPlaceholder('Merchant or reference').fill(merchant)
  // The page can still be settling on its first view, so make sure "All" took.
  await expect(async () => {
    await main.getByRole('button', { name: 'All', exact: true }).click()
    await expect(main.getByText('Nothing waiting for review')).toHaveCount(0, { timeout: 1000 })
  }).toPass()
  // The payment list rows (each has a category picker), not the match suggestions above them.
  return main.getByRole('listitem').filter({ hasText: rowText }).filter({ has: page.getByRole('combobox', { name: 'Category' }) }).first()
}

test('setting "For" on a UPI payment adds it to Settle up, and setting it back removes it', async ({ page }) => {
  const bms = await upiRow(page, 'BOOKMYSHOW')
  const forChip = bms.getByRole('combobox', { name: 'For' })
  await expect(forChip).toHaveValue('u_kamesh')
  await forChip.selectOption({ label: 'Lekhaa' })
  await expect(bms.getByRole('link', { name: 'Settle up' })).toBeVisible()

  await openPage(page, 'Settle up')
  const entry = row(page.getByRole('main'), 'BOOKMYSHOW')
  await expect(entry).toContainText('From UPI')
  await expect(entry).toContainText('You paid for Lekhaa')

  const again = await upiRow(page, 'BOOKMYSHOW')
  await again.getByRole('combobox', { name: 'For' }).selectOption({ label: 'Me' })
  await expect(again.getByRole('link', { name: 'Settle up' })).toHaveCount(0)
  await openPage(page, 'Settle up')
  await expect(page.getByRole('main').getByText('BOOKMYSHOW')).toHaveCount(0)
})

test('bulk "Set For…" on selected UPI payments', async ({ page }) => {
  const bms = await upiRow(page, 'BOOKMYSHOW')
  await bms.getByRole('checkbox', { name: 'Select', exact: true }).check()
  await page.getByRole('button', { name: 'Set For…' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'For' }).selectOption({ label: 'Lekhaa' })
  await expect(dialog.getByText('Lekhaa owes the payer ₹900 in Settle up.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(bms.getByRole('combobox', { name: 'For' })).toHaveValue('u_lekhaa')
})

test('money received from a member can be recorded as them paying you back', async ({ page }) => {
  const credit = await upiRow(page, 'LEKHAA', '+₹1,500')
  await expect(credit).toContainText('Record as Lekhaa paying you back?')
  await credit.getByRole('button', { name: 'Add to Settle up' }).click()
  await expect(credit.getByRole('link', { name: 'Paid back · Settle up' })).toBeVisible()

  await openPage(page, 'Settle up')
  await expect(row(page.getByRole('main'), '₹1,500')).toContainText('Settlement')
})

test('uncategorized payments ask what they were for, and SIPs get their own category', async ({ page }) => {
  const amazon = await upiRow(page, 'AMAZON')
  const note = amazon.getByRole('textbox', { name: 'What was this for?' })
  await note.fill('Birthday gift')
  await note.press('Enter')
  await amazon.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Shopping' })
  await expect(amazon).toContainText('Birthday gift')

  await page.getByRole('button', { name: 'Add payment' }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('What was this for?')).toBeVisible()
  await dialog.getByPlaceholder(/Sri Lakshmi Stores/).fill('Groww SIP')
  await expect(dialog.getByText(/Suggested: SIP \/ Investments/)).toBeVisible()
  await expect(dialog.getByText('Note (optional)')).toBeVisible()
})
