import { expect, test } from '@playwright/test'
import { openPage, signIn } from './helpers'

// Real account deletion needs Supabase (the API deletes the login); these cover what demo mode shows.

test('the public page explains how to delete an account, without signing in', async ({ page }) => {
  await page.goto('/delete-account')
  await expect(page.getByRole('heading', { name: 'Delete your KleanAspect account' })).toBeVisible()
  await expect(page.getByText(/Settings/).first()).toBeVisible()
  await page.getByRole('link', { name: 'Sign in to delete' }).click()
  await expect(page).toHaveURL(/\/login$/)
})

test('demo mode has no Delete account option', async ({ page }) => {
  await signIn(page)
  await openPage(page, 'Settings')
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Delete account/ })).toHaveCount(0)
})
