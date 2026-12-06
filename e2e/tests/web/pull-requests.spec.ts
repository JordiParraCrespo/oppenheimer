import type { APIRequestContext } from '@playwright/test';
import { expect, type Page, test } from '@playwright/test';
import { query } from '../../support/db';
import { connectInstallation, GITHUB_STUB_URL, pairHost } from '../../support/sessions';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * Pull requests, in a browser, against the real control plane: the queue read
 * live from GitHub through the workspace's installation and narrowed by its
 * facets, a pull request opening on its description and its changes and Back
 * to the description, a review that only approves and one that approves and
 * merges in the user's name, a merge from the queue, watched repositories set
 * in Settings, analytics, and the review deck walking the queue a card at a
 * time.
 *
 * Only GitHub is faked (`support/github-stub.ts`, `github-stub-pulls.ts`). The
 * stub's viewer is `ana-dev`, whose branches and sessions' `oppenheimer/…`
 * branches are "Mine". A merge changes the stub, so the suite resets it first.
 */
// Both describes drive one GitHub stub, whose pull requests and refusals are global: they take turns.
test.describe.configure({ mode: 'serial' });

test.describe('Pull requests', () => {
  test.beforeEach(async () => {
    const reset = await fetch(`${GITHUB_STUB_URL}/__stub/pulls/reset`, { method: 'POST' });
    expect(reset.ok, 'the GitHub stub resets its pull requests').toBe(true);
  });

  test('the queue, a description, a review that merges, a merge from the queue, analytics', async ({
    page,
  }) => {
    test.slow();
    const owner = await provisionedUser('pulls');
    await connectInstallation(owner.api);
    await signInAs(page, owner.user);

    // ── Watched repositories: none until picked, in Settings ─────────────────
    // The queue reads only what the reader watches, so it starts empty.
    await page.goto('/pulls?scope=watching');
    await expect(page.getByText('You are not watching any repositories')).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('link', { name: 'Configure watched repositories' }).first().click();
    await expect(page).toHaveURL(/\/settings\/repositories$/);
    await watch(page, ['acme-labs/xrp-mobile', 'acme-labs/xrp-web']);

    // ── The queue opens on All: every open pull request it watches ───────────
    await page.goto('/sessions/new');
    await page.getByRole('link', { name: 'Pull requests' }).first().click();
    await expect(page).toHaveURL(/\/pulls$/);
    await expect(page.getByRole('heading', { name: 'PR queue' })).toBeVisible();
    await expect(rowButton(page, 'Store wallet tokens in the Keychain')).toBeVisible({
      timeout: 30_000,
    });
    await expect(rowButton(page, 'Bump react-native to 0.80')).toBeVisible();
    await expect(rowButton(page, 'Fix the empty state on the wallet screen')).toBeVisible();

    // ── Mine narrows it to yours and your sessions' ──────────────────────────
    await page.getByRole('button', { name: /^Mine/ }).click();
    await expect(page).toHaveURL(/scope=mine/);
    await expect(rowButton(page, 'Store wallet tokens in the Keychain')).toBeVisible();
    await expect(rowButton(page, 'Write down the release checklist')).toBeVisible();
    await expect(rowButton(page, 'Dark mode for the dashboard')).toBeVisible();
    // Somebody else's, asked of nobody: not here.
    await expect(rowButton(page, 'Bump react-native to 0.80')).toHaveCount(0);

    // Auth is a risky path, so the Keychain change is in the deep lane whatever its size.
    await page.getByRole('button', { name: /^Difficulty/ }).click();
    await page.getByRole('menuitemradio', { name: /^Deep/ }).click();
    await expect(page).toHaveURL(/lane=deep/);
    await expect(rowButton(page, 'Store wallet tokens in the Keychain')).toBeVisible();
    await expect(rowButton(page, 'Write down the release checklist')).toHaveCount(0);
    // Back from a pull request returns to the queue as it was left.
    await rowButton(page, 'Store wallet tokens in the Keychain').click();
    await page.getByRole('button', { name: 'Back to the queue' }).click();
    await expect(page).toHaveURL(/lane=deep/);
    await expect(rowButton(page, 'Write down the release checklist')).toHaveCount(0);
    await page.getByRole('button', { name: /^Difficulty/ }).click();
    await page.getByRole('menuitemradio', { name: /^All/ }).click();
    await expect(rowButton(page, 'Write down the release checklist')).toBeVisible();

    // ── Review requests ──────────────────────────────────────────────────────
    await page.getByRole('button', { name: /^Review requests/ }).click();
    await expect(rowButton(page, 'Fix the empty state on the wallet screen')).toBeVisible();
    await expect(rowButton(page, 'Rework the settings layout')).toBeVisible();

    // ── A pull request ───────────────────────────────────────────────────────
    await rowButton(page, 'Fix the empty state on the wallet screen').click();
    await expect(page).toHaveURL(/\/pulls\/[0-9a-f-]+\/\d+\/14$/);
    // It opens on its description, GitHub's Markdown as elements: no syntax, no template comment.
    await expect(page.getByRole('heading', { name: 'How to test' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByRole('listitem').filter({ hasText: 'shows the prompt' }).getByRole('checkbox'),
    ).toBeChecked();
    await expect(page.getByRole('cell', { name: 'Spinner' })).toBeVisible();
    await expect(page.getByText('What did you change')).toHaveCount(0);
    // Beside it, the rail: whether it merges cleanly, who commented, who reviews it, its checks.
    await expect(page.getByText('Merge status')).toBeVisible();
    await expect(page.getByText('Can merge without conflicts')).toBeVisible();
    await expect(page.getByText('@ana-dev').first()).toBeVisible();
    // The Chat tab is the review session; with no host online it cannot start one.
    await page.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(page).toHaveURL(/view=chat/);
    await expect(page.getByRole('button', { name: 'Start review session' })).toBeDisabled({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: 'Description', exact: true }).click();
    // Two views only, and a link that still names the retired Briefing opens the description.
    await expect(page.getByRole('button', { name: 'Briefing' })).toHaveCount(0);
    await page.goto(`${page.url()}?view=briefing`);
    await expect(page.getByRole('heading', { name: 'How to test' })).toBeVisible({
      timeout: 30_000,
    });

    // Its changes, from GitHub's patch.
    await page.getByRole('button', { name: /^Changes/ }).click();
    await expect(page).toHaveURL(/view=changes/);
    await expect(page.getByText('src/screens/wallet/EmptyWallet.tsx').first()).toBeVisible({
      timeout: 30_000,
    });
    // The bar keeps its views on Changes, with the diff's layout beside them, and
    // Description is the pull request's bare address.
    await expect(page.getByRole('button', { name: 'Split', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Description', exact: true }).click();
    await expect(page).toHaveURL(/\/pulls\/[0-9a-f-]+\/\d+\/14$/);
    await expect(page.getByRole('heading', { name: 'How to test' })).toBeVisible();

    // ── Approve and merge, as the user ───────────────────────────────────────
    await page.getByRole('button', { name: /Submit review/ }).click();
    await page.getByRole('radio', { name: /^Approve and merge/ }).click();
    await page.getByRole('button', { name: 'Approve and merge', exact: true }).click();
    await expect(page.getByText('Approved and merged.')).toBeVisible({ timeout: 30_000 });

    // ── Approve alone leaves the merge to the reader ─────────────────────────
    await page.goto('/pulls?scope=requested');
    await rowButton(page, 'Rework the settings layout').click();
    await page.getByRole('button', { name: /Submit review/ }).click();
    await page.getByRole('radio', { name: /^Approve Approves as you/ }).click();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('Approved.', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Open', { exact: true })).toBeVisible();

    // ── Merge from the queue ─────────────────────────────────────────────────
    await page.goto('/pulls');
    const row = page.getByRole('row').filter({ hasText: 'Write down the release checklist' });
    await row.getByRole('button', { name: 'Merge' }).click();
    await row.getByRole('button', { name: 'Confirm merge' }).click();
    await expect(page.getByText(/Merged .*#16/)).toBeVisible({ timeout: 30_000 });
    // ── Watching: the rest of what the reader watches ────────────────────────
    // What holds a row names itself; the conflicted migration cannot merge.
    await page.getByRole('button', { name: /^Watching/ }).click();
    const held = page.getByRole('row').filter({ hasText: 'Migrate the sessions table' });
    await expect(held.getByRole('button', { name: 'Merge' })).toBeDisabled({ timeout: 30_000 });

    // ── Analytics reads the picks ────────────────────────────────────────────
    // The sidebar's rows are the design system's routine items: list items that navigate.
    const analytics = page.locator('[data-slot="routine-item"]', { hasText: 'Analytics' });
    const merged = page
      .locator('[data-slot="chart-hero"]', { hasText: 'PRs merged' })
      .locator('.figures')
      .first();
    // The sidebar's Analytics opens Analytics' GitHub tab.
    await analytics.click();
    await expect(page).toHaveURL(/\/analytics\/github/);
    await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // The watched repositories' merged pull requests count.
    await expect(merged).toHaveText(/^[1-9]\d*$/, { timeout: 30_000 });
    await expect(page.getByText('Lane mix')).toBeVisible();

    // Unwatched, their pull requests leave the queue and the range.
    await page.goto('/settings/repositories');
    for (const name of ['acme-labs/xrp-mobile', 'acme-labs/xrp-web']) {
      const unwatch = page.getByRole('button', { name: `Stop watching ${name}` });
      await unwatch.click();
      await expect(unwatch).toHaveCount(0, { timeout: 30_000 });
    }
    // In the app, not a reload: the period's numbers are kept in the browser
    // for a minute, and a reload could restore them from before the unwatch.
    await page.getByRole('link', { name: 'Back to console' }).click();
    await page.getByRole('link', { name: 'Pull requests' }).first().click();
    await page.getByRole('button', { name: /^Watching/ }).click();
    await expect(page.getByText('You are not watching any repositories')).toBeVisible({
      timeout: 30_000,
    });
    await expect(held).toHaveCount(0);
    await page.locator('[data-slot="routine-item"]', { hasText: 'Analytics' }).click();
    await expect(merged).toHaveText('0', { timeout: 30_000 });
  });

  /**
   * The review deck: the queue one pull request at a time. A card leads with
   * its brief, written by the model from the pull request it was actually
   * sent, and each action moves on to the next card without a list between.
   */
  test('the review deck walks the queue a card at a time: brief, previous and next, request changes, merge', async ({
    page,
  }) => {
    test.slow();
    const owner = await provisionedUser('pulls-deck');
    await connectInstallation(owner.api);
    await signInAs(page, owner.user);
    await page.goto('/settings/repositories');
    await watch(page, ['acme-labs/xrp-mobile', 'acme-labs/xrp-web']);

    // ── Review next opens the deck on the queue's first pull request ─────────
    await page.goto('/pulls?scope=mine');
    await expect(rowButton(page, 'Store wallet tokens in the Keychain')).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole('button', { name: /Review next/ }).click();
    await expect(page).toHaveURL(/\/pulls\/review\?.*scope=mine/);
    const card = page.getByRole('article');
    await expect(
      card.getByRole('heading', { name: 'Store wallet tokens in the Keychain' }),
    ).toBeVisible();
    await expect(page.getByText('1 of 3')).toBeVisible();
    // The brief is this pull request's: its title and its files reached the model.
    await expect(card.getByText('In short: Store wallet tokens in the Keychain.')).toBeVisible({
      timeout: 30_000,
    });
    await expect(card.getByText('Changes src/auth/keychain.ts')).toBeVisible();
    await expect(card.getByText('Brief written by the model')).toBeVisible();
    // What holds it is said, and the merge is not offered.
    await expect(
      page.getByText('Cannot merge yet: Waiting for a required approval.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Merge/ })).toBeDisabled();

    // ── Opening its details and coming Back lands on the same card ───────────
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/pulls\/[^/]+\/\d+\/\d+$/);
    await page.getByRole('button', { name: 'Back to the review' }).click();
    await expect(
      card.getByRole('heading', { name: 'Store wallet tokens in the Keychain' }),
    ).toBeVisible();

    // ── The arrows step through without acting; a merge takes two presses ────
    await page.keyboard.press('ArrowRight');
    await expect(card.getByRole('heading', { name: 'Dark mode for the dashboard' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(
      card.getByRole('heading', { name: 'Store wallet tokens in the Keychain' }),
    ).toBeVisible();
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByText('2 of 3')).toBeVisible();
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(
      card.getByRole('heading', { name: 'Write down the release checklist' }),
    ).toBeVisible();
    await expect(page.getByText('3 of 3')).toBeVisible();
    await page.keyboard.press('m');
    await expect(page.getByText(/Merged .*#16/)).toHaveCount(0);
    await page.getByRole('button', { name: /Press again to merge/ }).click();
    await expect(page.getByText(/Merged .*#16/)).toBeVisible({ timeout: 30_000 });
    // It was the last card.
    await expect(page.getByText('That was the last one')).toBeVisible({ timeout: 30_000 });

    // ── Somebody else's: request changes, then the next card ─────────────────
    await page.goto('/pulls/review?scope=requested');
    await expect(card.getByRole('heading', { name: 'Rework the settings layout' })).toBeVisible({
      timeout: 30_000,
    });
    await page.keyboard.press('c');
    const words = page.getByRole('textbox', { name: 'Request changes' });
    await words.fill('The empty state needs a retry button.');
    await words.press('Control+Enter');
    await expect(page.getByText('Review submitted.')).toBeVisible({ timeout: 30_000 });
    await expect(
      card.getByRole('heading', { name: 'Fix the empty state on the wallet screen' }),
    ).toBeVisible();
    // Approve is one press.
    await page.getByRole('button', { name: /^Approve(?! and)/ }).click();
    await expect(page.getByText('Approved.', { exact: true })).toBeVisible({ timeout: 30_000 });
  });

  /**
   * A review session is listed under For review and never under Sessions, so
   * it is deleted from there or from its Chat tab: the bar's bin and the
   * row's menu each ask for the sessions' close. The host is a paired row
   * with no runner, so the close is owed and the row must still leave.
   */
  test('a review session is deleted from its Chat tab and from For review', async ({ page }) => {
    test.slow();
    const owner = await provisionedUser('pulls-review');
    await connectInstallation(owner.api);
    const hostId = await pairHost(owner.api, 'review-host');
    await signInAs(page, owner.user);
    await page.goto('/settings/repositories');
    await watch(page, ['acme-labs/xrp-mobile']);

    await page.goto('/pulls');
    await page.getByRole('button', { name: /^Review requests/ }).click();
    await rowButton(page, 'Fix the empty state on the wallet screen').click();
    await expect(page).toHaveURL(/\/pulls\/[0-9a-f-]+\/\d+\/14$/);
    const [, installationId, githubRepoId] =
      /\/pulls\/([0-9a-f-]+)\/(\d+)\/14/.exec(page.url()) ?? [];
    const chat = `/pulls/${installationId}/${githubRepoId}/14?view=chat`;
    const forReview = page.getByRole('link', { name: /^#14 Fix the empty state/ });

    // ── From the Chat tab's bar ──────────────────────────────────────────────
    const first = await startReview(owner.api, chat, hostId);
    await page.goto(chat);
    await expect(forReview).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Delete review session' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByText('Delete the review session of #14?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Delete session' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(forReview).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Start review session' })).toBeVisible();
    // The close is owed to an offline host; a read from the server still leaves it out.
    expect(await closeRequested(first)).toBe(true);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Start review session' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(forReview).toHaveCount(0);

    // ── From the row's menu under For review ────────────────────────────────
    const second = await startReview(owner.api, chat, hostId);
    await page.goto('/pulls');
    await expect(forReview).toBeVisible({ timeout: 30_000 });
    await forReview.hover();
    await page.getByRole('button', { name: 'Session actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await dialog.getByRole('button', { name: 'Delete session' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(forReview).toHaveCount(0);
    expect(await closeRequested(second)).toBe(true);
  });
});

test.describe('Pull requests when GitHub answers in part', () => {
  test.beforeEach(async () => {
    const reset = await fetch(`${GITHUB_STUB_URL}/__stub/pulls/reset`, { method: 'POST' });
    expect(reset.ok, 'the GitHub stub resets its pull requests').toBe(true);
  });

  test.afterEach(async () => {
    await fetch(`${GITHUB_STUB_URL}/__stub/pulls/reset`, { method: 'POST' });
  });

  test('a repository whose checks GitHub refuses keeps its rows and says what to grant', async ({
    page,
  }) => {
    test.slow();
    // An installation without Checks: read, as met on a real one (#244).
    await fetch(`${GITHUB_STUB_URL}/__stub/checks-refused/acme-labs/xrp-mobile`, { method: 'PUT' });
    const owner = await provisionedUser('pullsrefused');
    await connectInstallation(owner.api);
    await signInAs(page, owner.user);
    await page.goto('/settings/repositories');
    await watch(page, ['acme-labs/xrp-mobile', 'acme-labs/xrp-web']);

    await page.goto('/pulls');
    // The notice passes in a few seconds, so it is read first: it is said with the first read.
    await expect(page.getByText(/the App needs Checks: read/)).toBeVisible({ timeout: 30_000 });
    // The queue renders: the refused repository's rows and the other repository's alike.
    await expect(rowButton(page, 'Store wallet tokens in the Keychain')).toBeVisible({
      timeout: 30_000,
    });
    await expect(rowButton(page, 'Dark mode for the dashboard')).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: 'Store wallet tokens in the Keychain' });
    await expect(row.getByText('Checks unavailable').first()).toBeVisible();
  });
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

function rowButton(page: Page, title: string) {
  return page.getByRole('button', { name: title, exact: true });
}

/** Starts a review session through the API: the console cannot, with no host online. */
async function startReview(api: APIRequestContext, chat: string, hostId: string): Promise<string> {
  const address = chat.replace(/\?.*$/, '');
  const response = await api.post(`/api/v1${address}/review-session`, {
    data: { hostId },
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    failOnStatusCode: false,
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { sessionId: string }).sessionId;
}

async function closeRequested(sessionId: string): Promise<boolean> {
  const [row] = await query<{ owed: boolean }>(
    `SELECT "closeRequestedAt" IS NOT NULL AS owed FROM "work_session" WHERE "id" = $1`,
    [sessionId],
  );
  return row?.owed ?? false;
}
