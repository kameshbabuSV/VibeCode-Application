import { expect, test, type Page } from '@playwright/test'
import { isPhone, openPage, signIn, skipTour } from './helpers'

// Fingerprint / face unlock, with Chrome's virtual authenticator standing in for the phone's sensor.
// Browsers refuse it on an IP address, so this file uses localhost instead of 127.0.0.1.
test.use({ baseURL: `http://localhost:${process.env.E2E_PORT ?? 5180}` })

async function sensor(page: Page, { verified = true } = {}) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: verified, automaticPresenceSimulation: true },
  })
  return { cdp, authenticatorId }
}

async function switchToPicker(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: /Kamesh (Admin|Member)$/ }).last().click()
  await page.getByRole('button', { name: 'Switch profile' }).click()
}

const card = (page: Page) => page.getByRole('heading', { name: 'Fingerprint or face unlock' }).locator('xpath=ancestor::div[contains(@class,"rounded-xl")][1]')

test('turn on fingerprint unlock, open the profile with it, turn it off', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop' && test.info().project.name !== 'phone', 'Chromium only')
  const { cdp, authenticatorId } = await sensor(page)
  await signIn(page)

  await openPage(page, 'Settings')
  await expect(card(page)).toBeVisible()
  await card(page).getByRole('button', { name: 'Turn on' }).click()
  await expect(card(page).getByText(/^On for this device/)).toBeVisible()
  await expect(card(page).getByText(/^Done\. Next time/)).toBeVisible()

  // Back to the profile screen: the device prompt opens by itself and the profile opens without the PIN
  // (back on the page Kamesh was on, as with the PIN).
  const settings = page.getByRole('heading', { name: 'Settings', level: 1 })
  await switchToPicker(page)
  await page.getByRole('button', { name: /Kamesh/ }).click()
  await expect(settings).toBeVisible()

  // If the person cancels (here: the sensor can't verify them), the PIN still works.
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false })
  await switchToPicker(page)
  await page.getByRole('button', { name: /Kamesh/ }).click()
  await expect(page.getByRole('button', { name: /^Use / })).toBeVisible()
  await expect(page.getByText(/Use .+, or enter your PIN/)).toBeVisible()
  for (const d of '1234') await page.getByRole('button', { name: d, exact: true }).click()
  await expect(settings).toBeVisible()

  // Turn it off: the profile screen goes back to the PIN only.
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true })
  await openPage(page, 'Settings')
  await card(page).getByRole('button', { name: 'Turn off' }).click()
  await expect(card(page).getByRole('button', { name: 'Turn on' })).toBeVisible()
  await switchToPicker(page)
  await page.getByRole('button', { name: /Kamesh/ }).click()
  await expect(page.getByText('Enter your 4-digit PIN')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Use / })).toHaveCount(0)
})

test('a device without a fingerprint or face check shows nothing', async ({ page }) => {
  // This computer may really have one (Windows Hello): pretend it doesn't.
  await page.addInitScript(() => {
    if (window.PublicKeyCredential) PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => false
  })
  await signIn(page)
  await openPage(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Your PIN' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Fingerprint or face unlock' })).toHaveCount(0)
})

test('a new profile is offered fingerprint unlock straight after it is created', async ({ page }) => {
  await sensor(page)
  await signIn(page)
  await switchToPicker(page)
  await page.getByRole('button', { name: 'Add member' }).click()
  await page.getByLabel('Your name').fill('Ravi')
  await page.getByLabel('PIN', { exact: true }).fill('1357')
  await page.getByLabel('Confirm PIN').fill('1357')
  await page.getByRole('button', { name: 'Create profile' }).click()

  await expect(page.getByRole('heading', { name: /^Use .+ next time\?$/ })).toBeVisible()
  await page.getByRole('button', { name: 'Turn on' }).click()
  await skipTour(page)
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Ravi/ })).toBeVisible()

  // Next time Ravi opens without the PIN.
  if (isPhone(page)) await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('button', { name: /Ravi (Admin|Member)$/ }).last().click()
  await page.getByRole('button', { name: 'Switch profile' }).click()
  await page.getByRole('button', { name: /Ravi/ }).first().click()
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Ravi/ })).toBeVisible()
})

test('a phone that already holds the key (restored from a backup) is recognised, not refused', async ({ page }) => {
  await sensor(page)
  await signIn(page)
  await openPage(page, 'Settings')
  await card(page).getByRole('button', { name: 'Turn on' }).click()
  await expect(card(page).getByText(/^On for this device/)).toBeVisible()

  // A "new phone" with the same key from a Google / iCloud backup: the key is there, the app doesn't know yet.
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('life-maintenance:biometric:')).forEach((k) => localStorage.removeItem(k)))
  await page.reload()
  await expect(card(page).getByRole('button', { name: 'Turn on' })).toBeVisible()
  await card(page).getByRole('button', { name: 'Turn on' }).click()
  await expect(card(page).getByText(/^On for this device/)).toBeVisible()
  await expect(card(page).getByText(/already/i)).toHaveCount(0)

  await switchToPicker(page)
  await page.getByRole('button', { name: /Kamesh/ }).click()
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
})
