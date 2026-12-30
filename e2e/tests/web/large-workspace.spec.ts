import { expect, test } from '@playwright/test';
import { type LargeWorkspace, seedLargeWorkspace } from '../../support/large-workspace';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A workspace with more projects, milestones and bots than the console's
 * caps. Each list and picker here once read a capped list and could not reach
 * the row past it: a picker fed `{ limit: 100 }`, a milestone field over a
 * walk that stopped at a thousand, a project named only if the walk held it.
 * The row past every cap is reached, named and picked.
 */

let owner: Awaited<ReturnType<typeof provisionedUser>>;
let seeded: LargeWorkspace;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(300_000);
  owner = await provisionedUser('large');
  seeded = await seedLargeWorkspace(owner.api);
});

test('the API finds the project past every walk by its address name and by a search', async () => {
  const bySlug = await owner.api.get(`/api/v1/projects?slugs=${seeded.farProject.slug}`);
  expect(bySlug.status()).toBe(200);
  const { data } = (await bySlug.json()) as { data: { id: string }[] };
  expect(data.map((row) => row.id)).toEqual([seeded.farProject.id]);

  const byName = await owner.api.get(
    `/api/v1/milestones?q=${encodeURIComponent(seeded.farMilestone.name)}`,
  );
  expect(byName.status()).toBe(200);
  const milestones = (await byName.json()) as { data: { id: string }[] };
  expect(milestones.data.map((row) => row.id)).toContain(seeded.farMilestone.id);
});

test('New session’s project picker finds the project past the walk', async ({ page }) => {
  await signInAs(page, owner.user);
  await page.goto('/sessions/new');
  await page.getByRole('button', { name: 'Project', exact: true }).first().click();
  await page.getByPlaceholder('Search projects…').fill(seeded.farProject.name);
  await expect(page.getByRole('option', { name: seeded.farProject.name })).toBeVisible({
    timeout: 30_000,
  });
});

test('a new task’s Milestone field finds the milestone past the walk, and keeps it', async ({
  page,
}) => {
  await signInAs(page, owner.user);
  await page.goto('/plan');
  await page.getByRole('button', { name: 'New task' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('option', { name: seeded.ledger.name, exact: true }).click();
  await dialog.getByRole('button', { name: 'Milestone', exact: true }).click();
  await page.getByPlaceholder('Search milestones').last().fill(seeded.farMilestone.name);
  await page.getByRole('option', { name: seeded.farMilestone.name }).click({ timeout: 30_000 });
  await expect(dialog.getByRole('button', { name: 'Milestone', exact: true })).toContainText(
    seeded.farMilestone.name,
  );
});

test('a bot past the walk opens by its address', async ({ page }) => {
  await signInAs(page, owner.user);
  await page.goto(`/bots/${seeded.farBot.id}`);
  await expect(page.getByText(seeded.farBot.name).first()).toBeVisible({ timeout: 30_000 });
});
