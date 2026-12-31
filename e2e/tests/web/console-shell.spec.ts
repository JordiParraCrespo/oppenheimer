import { expect, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * The console's chrome, end to end: what the version-1 artboards draw and,
 * just as deliberately, what they do not — one column of chrome, no second bar,
 * and an account menu that is the only place appearance and language live.
 * What `useAuthorizedNav` decides is its own unit spec in the kit.
 */
test('the console is a rail, a sidebar and a pane, with no chrome bar over them', async ({
  page,
}) => {
  const owner = await provisionedUser('consoleshell');
  await signInAs(page, owner.user);

  await page.goto('/sessions');

  // The brand row names the product: the workspace is personal in version 1.
  // It is a real link to the front door, so it opens in a new tab like any
  // link; as plain text, a right-click on it offered nothing to open.
  await expect(page.getByRole('link', { name: 'Oppenheimer', exact: true })).toHaveAttribute(
    'href',
    '/',
  );
  // The sidebar's own: on New session the tab strip lights a New session tab too.
  await expect(
    page.locator('[data-slot="sidebar"]').getByRole('link', { name: 'New session', exact: true }),
  ).toBeVisible();
  // The list is grouped by project, under a head named for the sessions; the
  // rail to the left of it is where the console's lists are switched.
  await expect(
    page.locator('[data-slot="sidebar-list-head"]').getByText('Sessions', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sessions', exact: true })).toBeVisible();
  // Side by side, not stacked: the sidebar's panel is fixed to the viewport,
  // and it once started under the rail, which hid its first column.
  // Polled, because the panel animates its `left` into place.
  const rail = await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox();
  await expect
    .poll(
      async () => (await page.getByRole('textbox', { name: 'Search sessions' }).boundingBox())?.x,
    )
    .toBeGreaterThanOrEqual((rail?.x ?? 0) + (rail?.width ?? 0));

  await expect(page.getByRole('button', { name: 'Search' })).toHaveCount(0);
  // One, in the page's own bar.
  await expect(page.getByRole('button', { name: 'Toggle sidebar' })).toHaveCount(1);

  await owner.api.dispose();
});

test('the account menu holds appearance, language and the way out — and nothing else', async ({
  page,
}) => {
  const owner = await provisionedUser('consolemenu');
  await signInAs(page, owner.user);
  await page.goto('/sessions');

  await page
    .getByRole('button', { name: `${owner.user.firstName} ${owner.user.lastName}` })
    .click();
  const menu = page.getByRole('menu').first();

  await expect(menu.getByText(owner.user.email)).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Appearance' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Language' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Log out' })).toBeVisible();
  // Settings is the menu's one link (the 2026-09-26 export); Profile is not
  // hidden behind a permission — it is not a page.
  await expect(menu.getByRole('menuitem', { name: 'Settings' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'View profile' })).toHaveCount(0);

  await owner.api.dispose();
});

test('a URL the console does not have answers inside the shell', async ({ page }) => {
  const owner = await provisionedUser('console404');
  await signInAs(page, owner.user);

  await page.goto('/nowhere');

  // The 404 keeps the sidebar: the reader is still in the product, with New
  // session one click away, rather than on a bare page — the sidebar's link,
  // and the page's own offer of the same.
  await expect(page.getByRole('link', { name: 'New session', exact: true })).toHaveCount(2);
  await expect(page.getByText('That page does not exist')).toBeVisible();

  await owner.api.dispose();
});

/**
 * Plan's two sidebars read their own route's search, and the shell that mounts
 * them outlives both routes. Leaving either one for another list rendered the
 * sidebar once more against a match that was already gone, which threw and
 * took the whole console to its error boundary — a crash a reader met by
 * switching lists, never by loading a URL, so every other spec here missed it.
 */
test('switching the rail away from Plan leaves the console drawn', async ({ page }) => {
  const owner = await provisionedUser('consolerail');
  await signInAs(page, owner.user);
  const broken = page.getByText('This screen could not be drawn');

  await page.goto('/plan/calendar');
  await page.getByRole('link', { name: 'Sessions', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'What should we work on?' })).toBeVisible();
  await expect(broken).toHaveCount(0);

  // The Inbox is a page of its own; Plan opens on its board.
  await page.getByRole('link', { name: 'Inbox', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible();
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(page).toHaveURL(/\/plan$/);
  await page.getByRole('link', { name: 'Automations', exact: true }).click();
  await expect(page).toHaveURL(/\/automations$/);
  await expect(broken).toHaveCount(0);

  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Plan' })
    .getByText('Calendar', { exact: true })
    .click();
  await expect(page).toHaveURL(/\/plan\/calendar$/);
  await page.getByRole('link', { name: 'Automations', exact: true }).click();
  await expect(page).toHaveURL(/\/automations$/);
  await expect(broken).toHaveCount(0);

  await owner.api.dispose();
});

/**
 * The rail's order is the reader's: dragging an item moves it, the order
 * comes back after a reload, a plain click on an item still opens its
 * list rather than picking it up, and the console opens on the first item:
 * the Inbox, until another is dragged above it.
 */
test('the rail is dragged into the reader’s own order, which a reload keeps', async ({ page }) => {
  const owner = await provisionedUser('consolerail');
  await signInAs(page, owner.user);
  await page.goto('/sessions');

  const rail = page.getByRole('navigation', { name: 'Main navigation' });
  const order = () =>
    rail.getByRole('link').evaluateAll((links) =>
      // The mark above the items leads home and is no list.
      links.map((link) => link.getAttribute('aria-label')).filter((n) => n !== 'Oppenheimer home'),
    );
  await expect
    .poll(order)
    .toEqual(['Inbox', 'Employees', 'Sessions', 'Automations', 'Plan', 'Analytics']);

  // Plan dragged onto the Inbox, in steps, so the drag layer sees a move past its 5px start.
  const plan = await rail.getByRole('link', { name: 'Plan' }).boundingBox();
  const inbox = await rail.getByRole('link', { name: 'Inbox' }).boundingBox();
  if (!plan || !inbox) throw new Error('the rail drew no items');
  await page.mouse.move(plan.x + plan.width / 2, plan.y + plan.height / 2);
  await page.mouse.down();
  await page.mouse.move(plan.x + plan.width / 2, inbox.y + inbox.height / 2, {
    steps: 12,
  });
  await page.mouse.up();

  await expect
    .poll(order)
    .toEqual(['Plan', 'Inbox', 'Employees', 'Sessions', 'Automations', 'Analytics']);
  // The drop did not open Plan: a drag is not a click.
  await expect(page).toHaveURL(/\/sessions/);

  await page.reload();
  await expect
    .poll(order)
    .toEqual(['Plan', 'Inbox', 'Employees', 'Sessions', 'Automations', 'Analytics']);

  await rail.getByRole('link', { name: 'Plan' }).click();
  await expect(page).toHaveURL(/\/plan/);

  // The console opens on whatever leads the rail: Plan, now.
  await page.goto('/sessions/new');
  await page.goto('/');
  await expect(page).toHaveURL(/\/plan/);

  await owner.api.dispose();
});
