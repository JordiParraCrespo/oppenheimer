import { expect, type Page, test } from '@playwright/test';
import { connectInstallation, GITHUB_STUB_URL } from '../../support/sessions';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * Analytics' GitHub tab, in a browser, against the real control plane: it
 * counts the pull requests of the repositories picked in Settings → Watched
 * repositories, read live from GitHub through the workspace's installation,
 * and nothing once they are unwatched.
 *
 * Only GitHub is faked (`support/github-stub.ts`, `github-stub-pulls.ts`).
 */
test('GitHub analytics counts the watched repositories, and none once unwatched', async ({
  page,
}) => {
  test.slow();
  const reset = await fetch(`${GITHUB_STUB_URL}/__stub/pulls/reset`, { method: 'POST' });
  expect(reset.ok, 'the GitHub stub resets its pull requests').toBe(true);
  const owner = await provisionedUser('github-analytics');
  await connectInstallation(owner.api);
  await signInAs(page, owner.user);

  await page.goto('/settings/repositories');
  await watch(page, ['acme-labs/xrp-mobile', 'acme-labs/xrp-web']);

  const merged = page
    .locator('[data-slot="chart-hero"]', { hasText: 'PRs merged' })
    .locator('.figures')
    .first();
  await page.goto('/analytics/github');
  await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute('aria-current', 'page');
  await expect(merged).toHaveText(/^[1-9]\d*$/, { timeout: 30_000 });
  await expect(page.getByText('Lane mix')).toBeVisible();

  await page.goto('/settings/repositories');
  for (const name of ['acme-labs/xrp-mobile', 'acme-labs/xrp-web']) {
    const unwatch = page.getByRole('button', { name: `Stop watching ${name}` });
    await unwatch.click();
    await expect(unwatch).toHaveCount(0, { timeout: 30_000 });
  }
  // In the app, not a reload: the period's numbers are kept in the browser
  // for a minute, and a reload could restore them from before the unwatch.
  await page.getByRole('link', { name: 'Back to console' }).click();
  await page.getByRole('link', { name: 'Analytics', exact: true }).first().click();
  await page.getByRole('link', { name: 'GitHub' }).click();
  await expect(merged).toHaveText('0', { timeout: 30_000 });
});

/** Settings → Watched repositories: pick each in the search, and see its row. */
async function watch(page: Page, names: string[]) {
  await page.getByRole('button', { name: 'Watch repositories' }).click();
  for (const name of names) {
    await page.getByRole('combobox', { name: 'Search repositories' }).fill(name);
    await page.getByRole('option', { name }).click();
  }
  await page.keyboard.press('Escape');
  for (const name of names) {
    await expect(page.getByRole('button', { name: `Stop watching ${name}` })).toBeVisible({
      timeout: 30_000,
    });
  }
}
