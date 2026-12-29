import { expect, type Page, test } from '@playwright/test';

/**
 * The console's public pages, `/privacy` and `/terms`, read by someone who is not
 * signed in — a reviewer checking the OAuth consent screen's links, a person
 * deciding whether to register. None of them may bounce a visitor to `/login`,
 * and each has to be reachable from the others and from the sign-in screen,
 * because that is the only way anyone finds them.
 *
 * Every page asserts its heading **and** a piece of the body below it: a page
 * whose chrome renders over an empty `<main>` (a translation key gone missing,
 * a section that threw) would otherwise pass on the title alone.
 */

/** The footer's legal links, which every public page carries. */
function legalNavigation(page: Page) {
  return page.getByRole('navigation', { name: 'Legal information' });
}

test.describe('Public pages, signed out', () => {
  // `/about` was given out as the product's page. The stack has no landing page
  // (`VITE_LANDING_URL`), so it has to end where `/` does, never on a blank page.
  test('the front door and `/about` open the sign-in form', async ({ page }) => {
    for (const address of ['/', '/about']) {
      await page.goto(address);
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    }
  });

  test('privacy lists what is processed and why, and is dated', async ({ page }) => {
    await page.goto('/privacy');

    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
    await expect(page.getByText(/This policy explains what personal data/)).toBeVisible();
    // The sections a reviewer reads it for: what data, and the Google half
    // Google's own verification asks about.
    await expect(page.getByRole('heading', { level: 2, name: '2. Data we process' })).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: '3. Google Sign-In and Google user data' }),
    ).toBeVisible();
    await expect(page.getByText(/^Last updated:/)).toBeVisible();
  });

  test('terms state the rules of use, and are dated', async ({ page }) => {
    await page.goto('/terms');

    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();
    await expect(page.getByText(/These terms govern authorized access/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '3. Acceptable use' })).toBeVisible();
    await expect(page.getByText(/^Last updated:/)).toBeVisible();
  });

  test('the footer and the header link the pages to each other', async ({ page }) => {
    await page.goto('/privacy');

    await legalNavigation(page).getByRole('link', { name: 'Terms of service' }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();

    await legalNavigation(page).getByRole('link', { name: 'Privacy policy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();

    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/login/);

    // And the header's Sign in, from a legal page.
    await page.goto('/terms');
    await page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('the sign-in screen links to the terms and the privacy policy', async ({ page }) => {
    await page.goto('/login');

    // "By continuing you agree to our Terms and Privacy Policy."
    await page.getByRole('link', { name: 'Terms', exact: true }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();

    await page.goto('/login');
    await page.getByRole('link', { name: 'Privacy Policy', exact: true }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();
  });
});
