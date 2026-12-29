import { expect, type Page, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * The public site: `/`, `/about`, `/privacy` and `/terms`, read by someone who is not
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
  test('the front door says what the product is and leads to an account', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: /Run coding agents on your own machines/ }),
    ).toBeVisible();
    await expect(
      page.getByRole('list', { name: 'Agents a session can run' }).getByText('Claude Code'),
    ).toBeVisible();

    // What Google's verification reviewer looks for on the home page.
    await page.getByRole('button', { name: 'What does signing in with Google share?' }).click();
    await expect(page.getByText(/It does not read Gmail/)).toBeVisible();

    await page.getByRole('main').getByRole('link', { name: 'Create account' }).first().click();
    await expect(page).toHaveURL(/\/register/);

    await page.goto('/');
    await page.getByRole('link', { name: 'Read the privacy policy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test('the header reaches a section, and every screenshot of the console is served', async ({
    page,
  }) => {
    await page.goto('/');

    await page
      .getByRole('navigation', { name: 'On this page' })
      .getByRole('link', { name: 'Questions' })
      .click();
    await expect(page.getByRole('heading', { level: 2, name: 'Questions' })).toBeInViewport();

    // A missing file answers with the console's own page, so its status says nothing.
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const shots = page.locator(`main img[src$="-${theme}.webp"]`);
      await expect(shots).toHaveCount(9);
      for (const shot of await shots.all()) {
        await shot.scrollIntoViewIfNeeded();
        await expect(shot).toHaveJSProperty('complete', true);
        await expect(shot).not.toHaveJSProperty('naturalWidth', 0);
      }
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
    await page.goto('/about');

    await legalNavigation(page).getByRole('link', { name: 'Terms of service' }).click();
    await expect(page).toHaveURL(/\/terms$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeVisible();

    await legalNavigation(page).getByRole('link', { name: 'Privacy policy' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeVisible();

    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);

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

test.describe('Public pages, for a reader whose language is Spanish', () => {
  test.use({ locale: 'es-ES' });

  // What breaks this: the page wording itself through the console's translator,
  // or its English instance writing the reader's saved language.
  test('the landing page is in English and the console stays in Spanish', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: /Run coding agents on your own machines/ }),
    ).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();

    await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('button', { name: 'Iniciar sesión', exact: true })).toBeVisible();
  });
});

test('signed in, `/about` still shows the landing page and `/` opens the console', async ({
  page,
}) => {
  const owner = await provisionedUser('landing');
  await signInAs(page, owner.user);

  await page.goto('/about');
  await expect(
    page.getByRole('heading', { level: 1, name: /Run coding agents on your own machines/ }),
  ).toBeVisible();

  await page.goto('/');
  await expect(page).toHaveURL(/\/inbox/);
  await owner.api.dispose();
});
