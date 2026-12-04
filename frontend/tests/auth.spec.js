import {test, expect} from '@playwright/test';
import {mutate, password, register} from './helpers.js';

test('signup validates inline and focuses a rejected server field after loading ends', async ({page}) => {
  const existing = await register(page, 'duplicate');
  await mutate(page.request, '/api/auth/logout');
  await page.goto('/signup');
  const username = page.getByLabel(/^Username/);
  const passwordInput = page.getByLabel(/^Password/);
  await username.fill(existing.username);
  await passwordInput.fill('short');
  await page.getByRole('button', {name: 'Create account', exact: true}).click();
  await expect(passwordInput).toBeFocused();
  await expect(passwordInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Use at least 12 characters for your new password.', {exact: true}).last()).toBeVisible();
  await passwordInput.fill(password);
  await page.getByRole('button', {name: 'Create account', exact: true}).click();
  await expect(username).toHaveAttribute('aria-invalid', 'true');
  await expect(username).toBeFocused();
  await expect(username).toBeEnabled();
  await expect(passwordInput).toHaveValue(password);
});
