import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { newUser, signedUpContext } from '../../support/auth';
import { findResetToken, query } from '../../support/db';
import { createOrganization, signInAs } from '../../support/web';

/**
 * Several accounts signed in on one browser, the console's half: the account
 * menu adds one beside the first, each tab acts as its own account and sees
 * nothing of the other's, and signing out of one leaves the rest. The API's
 * half (the header, the device's list, the refusals) is its integration spec.
 */

async function account(prefix: string, first: string, last: string, workspace: string) {
  const made = await signedUpContext(prefix, { verified: true });
  await createOrganization(made.api, workspace);
  await query(`UPDATE "user" SET "name" = $2, "firstName" = $3, "lastName" = $4 WHERE "id" = $1`, [
    made.userId,
    `${first} ${last}`,
    first,
    last,
  ]);
  return { ...made, name: `${first} ${last}`, workspace };
}

const accountRow = (page: Page, name: string) => page.getByRole('button', { name }).last();

/** The workspaces a reload of `page` reads, and the account its request named. */
async function workspacesAfterReload(page: Page) {
  const listed = page.waitForResponse(
    (response) =>
      /\/api\/v1\/organizations\/page\?/.test(response.url()) &&
      response.request().method() === 'GET',
  );
  await page.reload();
  const response = await listed;
  const { data } = (await response.json()) as { data: { name: string }[] };
  const names = data.map((row) => row.name);
  return { names, account: response.request().headers()['x-oppenheimer-account'] };
}

async function openAccounts(page: Page, from: string) {
  await accountRow(page, from).click();
  await page.getByRole('menuitem', { name: new RegExp(from) }).click();
}

async function newTab(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto('/sessions');
  return page;
}

test('two accounts in one browser: added from the menu, one per tab, kept apart, signed out apart', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const ada = await account('accounts-ada', 'Ada', 'Lovelace', 'Analytical Engines');
  const grace = await account('accounts-grace', 'Grace', 'Hopper', 'Harvard Computation Lab');

  await signInAs(page, ada.user);
  await page.goto('/sessions');

  // One account on the device: no list, only Add another account.
  await accountRow(page, ada.name).click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Add another account' }).click();
  await expect(page.getByRole('heading', { name: 'Add another account' })).toBeVisible();

  // A refused password leaves the tab on its account, back in the console at
  // once (it once read the 401 as the session ending) and after a reload.
  await page.fill('#email', grace.user.email);
  await page.fill('#password', 'not-the-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Incorrect email or password.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to the console' }).click();
  await expect(page).toHaveURL(/\/sessions/);
  await expect(accountRow(page, ada.name)).toBeVisible();
  expect((await workspacesAfterReload(page)).account).toBe(ada.userId);

  // Added: the tab is on the account just signed in, and says so.
  await accountRow(page, ada.name).click();
  await page.getByRole('menuitem', { name: 'Add another account' }).click();
  await page.fill('#email', grace.user.email);
  await page.fill('#password', grace.user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/sessions/, { timeout: 30_000 });
  await expect(page.getByText(`Signed in as ${grace.user.email}`)).toBeVisible();
  await expect(accountRow(page, grace.name)).toBeVisible();

  // A second tab, switched to Ada from the keyboard; the first stays on Grace.
  const second = await newTab(page.context());
  await second.bringToFront();
  await openAccounts(second, grace.name);
  await expect(second.getByRole('menuitemradio')).toHaveCount(2);
  const toAda = second.getByRole('menuitemradio', { name: new RegExp(ada.name) });
  await toAda.press('Enter');
  await expect(accountRow(second, ada.name)).toBeVisible({ timeout: 30_000 });

  const first = await workspacesAfterReload(page);
  expect(first.account).toBe(grace.userId);
  expect(first.names).toContain(grace.workspace);
  expect(first.names).not.toContain(ada.workspace);
  const other = await workspacesAfterReload(second);
  expect(other.account).toBe(ada.userId);
  expect(other.names).toContain(ada.workspace);
  expect(other.names).not.toContain(grace.workspace);

  // Log out in the second tab signs Ada out only: that tab moves to Grace.
  await accountRow(second, ada.name).click();
  await second.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(accountRow(second, grace.name)).toBeVisible({ timeout: 30_000 });
  expect((await workspacesAfterReload(page)).account).toBe(grace.userId);

  // Sign out of all accounts, from a tab with one left, signs every tab out.
  await page.goto('/sessions');
  await accountRow(page, grace.name).click();
  await expect(page.getByRole('menuitem', { name: 'Sign out of all accounts' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  await second.goto('/sessions');
  await expect(second).toHaveURL(/\/login/, { timeout: 30_000 });

  await ada.api.dispose();
  await grace.api.dispose();
});

test('Sign out of all accounts signs every tab out', async ({ page }) => {
  test.setTimeout(120_000);
  const ada = await account('accounts-all-ada', 'Ada', 'Lovelace', 'Analytical Engines');
  const grace = await account('accounts-all-grace', 'Grace', 'Hopper', 'Harvard Computation Lab');

  await signInAs(page, ada.user);
  await page.goto('/login?add=1');
  await page.fill('#email', grace.user.email);
  await page.fill('#password', grace.user.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(accountRow(page, grace.name)).toBeVisible({ timeout: 30_000 });
  const second = await newTab(page.context());
  await expect(accountRow(second, grace.name)).toBeVisible({ timeout: 30_000 });

  await openAccounts(page, grace.name);
  await page.getByRole('menuitem', { name: 'Sign out of all accounts' }).click();

  await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  // The other tab hears it and leaves the console without a reload.
  await expect(second).toHaveURL(/\/login/, { timeout: 30_000 });

  await ada.api.dispose();
  await grace.api.dispose();
});

// Regression: a forgotten password reached from Add another account bounced the
// signed-in tab to its console, and so did the reset link and its way on.
test('Add another account reaches a password reset and signs the account in after it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const ada = await account('accounts-reset-ada', 'Ada', 'Lovelace', 'Analytical Engines');
  const grace = await account('accounts-reset-grace', 'Grace', 'Hopper', 'Harvard Computation Lab');
  const rotated = 'Rotated!Password9';

  await signInAs(page, ada.user);
  await page.goto('/login?add=1');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL(/\/forgot-password\?add=/);
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.locator('#email').fill(grace.user.email);
  await expect(page.locator('#email')).toHaveValue(grace.user.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();

  let token: string | undefined;
  await expect
    .poll(async () => {
      token = await findResetToken(grace.user.email);
      return token;
    })
    .toBeTruthy();
  await page.goto(`/reset-password?token=${token}`);
  await page.fill('#password', rotated);
  await page.fill('#confirmPassword', rotated);
  await page.getByRole('button', { name: 'Save and sign in' }).click();
  await page.getByRole('link', { name: 'Continue to workspace' }).click();

  await expect(page.getByRole('heading', { name: 'Add another account' })).toBeVisible();
  await page.fill('#email', grace.user.email);
  await page.fill('#password', rotated);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(accountRow(page, grace.name)).toBeVisible({ timeout: 30_000 });

  await ada.api.dispose();
  await grace.api.dispose();
});

// Regression: a sign-up from Add another account moved the tab to the new
// account, whose switch landed it on Sessions and unmounted the sign-up form
// before it could open the first-run step that names the workspace.
test('Add another account can create a new account, which starts on naming its workspace', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const ada = await account('accounts-new-ada', 'Ada', 'Lovelace', 'Analytical Engines');
  const fresh = newUser('accounts-new');

  await signInAs(page, ada.user);
  await page.goto('/login?add=1');
  await page.getByRole('link', { name: 'Create one' }).click();
  await expect(page).toHaveURL(/\/register\?add=/);
  await page.fill('#firstName', fresh.firstName);
  await page.fill('#lastName', fresh.lastName);
  await page.fill('#email', fresh.email);
  await page.fill('#password', fresh.password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();

  await expect(page).toHaveURL(/\/onboarding\/workspace/, { timeout: 30_000 });
  const tab = await page.evaluate(() => sessionStorage.getItem('oppenheimer:account'));
  expect(tab).not.toBe(ada.userId);
  expect(tab).toBeTruthy();

  await ada.api.dispose();
});
