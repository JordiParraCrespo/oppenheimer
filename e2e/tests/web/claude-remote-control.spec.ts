import { expect, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * Settings → Agents' "Show sessions in the Claude app" is the account's, kept
 * by the API: it is off for a new account, a flip is saved, and it reads back
 * on after a reload. What breaks this: a switch drawn from a local guess, or
 * one that saves through a route that never stores it. That every host then
 * follows it is `tests/fleet/remote-control.spec.ts`.
 */
test('the Claude app switch is off for a new account and stays on once turned on', async ({
  page,
}) => {
  const owner = await provisionedUser('remotecontrol');
  await signInAs(page, owner.user);

  await page.goto('/settings/agents');
  const toggle = page.getByRole('switch', { name: 'Show sessions in the Claude app' });
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();

  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/profile/claude-remote-control') &&
      response.request().method() === 'PUT',
  );
  await toggle.click();
  expect((await saved).status()).toBe(200);

  await page.reload();
  await expect(toggle).toBeChecked();
  const read = await owner.api.get('/api/v1/profile/settings');
  expect(((await read.json()) as { claudeRemoteControl: boolean }).claudeRemoteControl).toBe(true);
});
