import { expect, type Page, test } from '@playwright/test';
import { query } from '../../support/db';
import { pairHost } from '../../support/sessions';
import { provisionedUser, reloadFromServer, signInAs } from '../../support/web';

/**
 * Bots in a browser, against the real control plane.
 *
 * One bot's whole life outside the chat: made blank from the Employees
 * sidebar, greeted in its chat (which says its provider needs a key first), renamed and
 * given another character on Profile, moved into a new sidebar group, its INSTRUCTIONS.md
 * edited and reverted, a fact added, reworded and forgotten, a home host
 * picked and saved, and deleted. The host is paired but no runner dials in:
 * Home host is about what the control plane holds.
 */

const toast = (page: Page, text: string) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text });

test('a bot from New bot to Delete bot', async ({ page }) => {
  test.slow();
  const owner = await provisionedUser('bots');
  await pairHost(owner.api, 'build-01');
  await signInAs(page, owner.user);

  // The rail's Employees opens the section, empty.
  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await expect(page).toHaveURL(/\/bots$/);
  await expect(page.getByRole('heading', { name: 'Make your first bot.' })).toBeVisible();
  await expect(page.getByText('No bots yet', { exact: true })).toBeVisible();

  // New bot: a blank bot, then its chat, which asks for the job.
  await page.getByRole('button', { name: 'New bot', exact: true }).first().click();
  await expect(page).toHaveURL(/\/bots\/[0-9a-f-]{36}$/);
  const chatUrl = page.url();
  const botId = chatUrl.split('/').pop() as string;
  // Its name is a physicist's, picked at random (`BOT_FIRST_NAMES`); the
  // empty chat greets the reader with it.
  const ready = page.getByText(/^Ask .+ anything\. It can read your sessions and act on them\.$/);
  await expect(ready).toBeVisible();
  const name = ((await ready.textContent()) ?? '').replace(/^Ask (.+) anything\..*$/, '$1');
  await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  // With a bot, Employees opens its chat rather than the greeting.
  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await expect(page).toHaveURL(chatUrl);
  // Send stays off while the bot's provider has no key, and says where to add one.
  await expect(
    page.getByRole('status').filter({ hasText: 'Anthropic has no key in this workspace yet' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send' })).toHaveAttribute('aria-disabled', 'true');

  // Settings from the panel's menu opens on Profile.
  await page
    .getByRole('complementary', { name: 'Activity' })
    .getByRole('button', { name: 'Bot options' })
    .click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page).toHaveURL(new RegExp(`/bots/${botId}/settings/profile$`));
  await expect(page.getByRole('heading', { name: 'Profile', level: 1 })).toBeVisible();

  // Rename, describe, save; the bar over the page follows.
  await page.getByLabel('Name', { exact: true }).fill('Release Bot');
  await page.getByLabel('Description', { exact: true }).fill('Ships changes and watches runs');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect(page.getByRole('banner').getByText('Release Bot')).toBeVisible();
  // Chat history: nothing said yet, so nothing to export or clear.
  await expect(page.getByText('No messages yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Clear history' })).toBeDisabled();

  // A character (an avatar colour) is a draft until Save, then the server's, and still after a reload.
  // Oppie, because no bot is named that at random, so none starts as it.
  await page.getByRole('button', { name: 'Oppie' }).click();
  await expect(page.getByRole('button', { name: 'Oppie' })).toHaveAttribute('aria-pressed', 'true');
  expect((await getBot(owner.api, botId)).avatarColor).not.toBe('tangerine');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect.poll(async () => (await getBot(owner.api, botId)).avatarColor).toBe('tangerine');
  await reloadFromServer(page);
  await expect(page.getByRole('button', { name: 'Oppie' })).toHaveAttribute('aria-pressed', 'true');

  // A new group in the sidebar, and the bot moved into it from its row's menu.
  await page.getByRole('link', { name: 'Open chat' }).click();
  await expect(page).toHaveURL(chatUrl);
  await page.getByRole('button', { name: 'New group', exact: true }).click();
  const groupName = page.getByRole('textbox', { name: 'Group name' });
  await groupName.fill('Engineering');
  await groupName.press('Enter');
  const engineering = page.locator('[data-slot="sidebar-project-header"]').filter({
    hasText: 'Engineering',
  });
  await expect(engineering).toContainText('0');
  const row = page.locator('[data-slot="bot-row"]').filter({ hasText: 'Release Bot' });
  await row.hover();
  await row.getByRole('button', { name: 'Bot options' }).click();
  await page.getByRole('menuitem', { name: 'Move to group' }).click();
  // The groups are a searchable list in the menu's Move to pane.
  await page.getByRole('option', { name: 'Engineering' }).click();
  await expect(engineering).toContainText('1');
  await expect(
    page.locator('[data-slot="sidebar-project-header"]').filter({ hasText: 'Ungrouped' }),
  ).toHaveCount(0);

  // INSTRUCTIONS.md: a revision saved, then reverted to the blank it was created with.
  await page.goto(`/bots/${botId}/settings/instructions`);
  const editor = page.getByRole('textbox', { name: 'INSTRUCTIONS.md' });
  await expect(editor).toHaveValue('');
  await editor.fill('# Job\n- Watch the nightly builds.');
  await page.getByRole('button', { name: 'Save revision' }).click();
  const history = page.locator('[data-slot="settings-list-row"]');
  await expect(history.filter({ hasText: 'Edited INSTRUCTIONS.md' })).toContainText('Current');
  await history.filter({ hasText: 'Created' }).getByRole('button', { name: 'Revert' }).click();
  await expect(history.filter({ hasText: 'Reverted to revision 1' })).toContainText('Current');
  await expect(editor).toHaveValue('');

  // Memory: a fact added, reworded and forgotten.
  await page.getByRole('link', { name: 'Memory' }).click();
  await expect(page.getByText('No facts yet. Add one below.')).toBeVisible();
  await page.getByRole('textbox', { name: 'New fact' }).fill('Prefers squash merges');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const fact = page.locator('[data-slot="settings-list-row"]').filter({
    hasText: 'squash merges',
  });
  await expect(fact).toContainText('Added by you');
  await fact.getByRole('button', { name: 'Edit' }).click();
  const rewording = page.getByRole('textbox', { name: 'Fact', exact: true });
  await rewording.fill('Prefers squash merges with the PR title');
  await rewording.press('Enter');
  await expect(fact).toContainText('Prefers squash merges with the PR title');
  await expect(fact).toContainText('Edited by you');
  await fact.getByRole('button', { name: /^Forget/ }).click();
  await expect(page.getByText('No facts yet. Add one below.')).toBeVisible();

  // Home host: none yet; the paired host, offline, picked as a draft, cancelled, then saved.
  await page.getByRole('link', { name: 'Home host' }).click();
  await expect(page).toHaveURL(new RegExp(`/bots/${botId}/settings/home-host$`));
  await expect(page.getByRole('radio', { name: /No home host/ })).toBeChecked();
  const host = page.getByRole('radio', { name: /build-01/ });
  await expect(page.getByText(/Offline/)).toBeVisible();
  await host.click();
  await expect(host).toBeChecked();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('radio', { name: /No home host/ })).toBeChecked();
  await host.click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect.poll(async () => (await getBot(owner.api, botId)).homeHostId).not.toBeNull();
  // The page's old address still opens it.
  await page.goto(`/bots/${botId}/settings/runs-on`);
  await expect(page).toHaveURL(new RegExp(`/bots/${botId}/settings/home-host$`));
  await expect(page.getByRole('radio', { name: /build-01/ })).toBeChecked();

  // Delete bot, behind its confirm, from the settings' menu: back to the list.
  await page.getByRole('button', { name: 'Bot options' }).click();
  await page.getByRole('menuitem', { name: 'Delete bot' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete “Release Bot”?' });
  await confirm.getByRole('button', { name: 'Delete bot' }).click();
  await expect(page).toHaveURL(/\/bots$/);
  await expect(toast(page, '“Release Bot” deleted.')).toBeVisible();
  expect((await owner.api.get(`/api/v1/bots/${botId}`)).status()).toBe(404);

  await owner.api.dispose();
});

async function getBot(
  api: Awaited<ReturnType<typeof provisionedUser>>['api'],
  id: string,
): Promise<{ avatarColor: string; homeHostId: string | null }> {
  const response = await api.get(`/api/v1/bots/${id}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as { avatarColor: string; homeHostId: string | null };
}

test("a provider's second key, each on its own row, the one out of credit marked", async ({
  page,
}) => {
  const owner = await provisionedUser('botkeys2');
  await signInAs(page, owner.user);
  await page.goto('/settings/model-providers');
  const anthropic = page.getByTestId('model-provider').filter({ hasText: 'Anthropic' });

  await anthropic.getByRole('button', { name: 'Add key' }).click();
  const first = page.getByRole('dialog', { name: 'Anthropic key' });
  await first.getByLabel('API key').fill('sk-ant-e2e-first-1111');
  await first.getByRole('button', { name: 'Save key' }).click();
  await expect(first).toBeHidden();

  await anthropic.getByRole('button', { name: 'Add another Anthropic key' }).click();
  const second = page.getByRole('dialog', { name: 'Another Anthropic key' });
  await second.getByLabel('API key').fill('sk-ant-e2e-second-2222');
  await second.getByRole('button', { name: 'Save key' }).click();
  await expect(second).toBeHidden();
  await expect(anthropic).toContainText('2 keys');
  const keys = page.getByTestId('model-provider-key');
  // Folded under the provider's chevron until it is opened.
  await expect(keys).toHaveCount(0);
  await anthropic.getByRole('button', { name: 'Show the Anthropic keys' }).click();
  await expect(keys).toHaveCount(2);
  await expect(keys.nth(0)).toContainText('Key ending in 1111');
  await expect(keys.nth(1)).toContainText('Key ending in 2222');

  // A turn refused for credit marks the key; the console says so on its row.
  await query(
    `UPDATE model_provider_credential SET "spentAt" = now() WHERE "organizationId" = $1 AND "keyHint" = '1111'`,
    [owner.organizationId],
  );
  await page.reload();
  await anthropic.getByRole('button', { name: 'Show the Anthropic keys' }).click();
  await expect(keys.nth(0)).toContainText('Key ending in 1111 · out of credit');
  await expect(anthropic).toContainText('2 keys · 1 out of credit');

  // Removing one leaves the other as the provider's only key, back on one row.
  await keys
    .nth(0)
    .getByRole('button', { name: 'Remove the Anthropic key ending in 1111' })
    .click();
  await expect(keys).toHaveCount(0);
  await expect(anthropic).toContainText('Key ending in 2222');
});

test('a model provider key from Settings, and a bot with no key moved onto it', async ({
  page,
}) => {
  const owner = await provisionedUser('botkeys');
  await signInAs(page, owner.user);

  await page.goto('/settings/model-providers');
  await expect(page.getByRole('heading', { name: 'Model providers', level: 1 })).toBeVisible();
  const glm = page.getByTestId('model-provider').filter({ hasText: 'GLM' });
  await expect(glm).toContainText('No key');

  // The key goes in a dialog and comes back only as its last four characters.
  await glm.getByRole('button', { name: 'Add key' }).click();
  const dialog = page.getByRole('dialog', { name: 'GLM key' });
  await dialog.getByLabel('API key').fill('zai-e2e-secret-4821');
  await dialog.getByRole('button', { name: 'Save key' }).click();
  await expect(dialog).toBeHidden();
  await expect(glm).toContainText('Key ending in 4821');
  await expect(page.getByText('zai-e2e-secret-4821')).toHaveCount(0);

  // A new bot starts on GLM, the provider with a key.
  const fresh = await owner.api.post('/api/v1/bots', { data: { name: 'Fresh Bot' } });
  expect(((await fresh.json()) as { provider: string }).provider).toBe('glm');

  // One left on Anthropic, which has no key, moves onto GLM when its chat
  // opens, and the model button no longer offers Anthropic beside it.
  const created = await owner.api.post('/api/v1/bots', {
    data: { name: 'Glm Bot', provider: 'anthropic' },
  });
  const botId = ((await created.json()) as { id: string }).id;
  await page.goto(`/bots/${botId}`);
  await expect(page.getByRole('button', { name: 'Model', exact: true })).toContainText('GLM-5.4');
  await expect
    .poll(
      async () =>
        (
          (await (await owner.api.get(`/api/v1/bots/${botId}`)).json()) as {
            provider: string;
          }
        ).provider,
    )
    .toBe('glm');
  await expect(page.getByText('Add a key')).toHaveCount(0);
  await page.getByRole('button', { name: 'Model', exact: true }).click();
  // The picker has a tab per provider it offers: GLM, and no Anthropic.
  await expect(page.getByRole('tab', { name: 'GLM' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Anthropic' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Remove forgets it.
  await page.goto('/settings/model-providers');
  await glm.getByRole('button', { name: 'Remove the GLM key' }).click();
  await expect(glm).toContainText('No key');
  await owner.api.dispose();
});

test('ChatGPT signs in from Settings with a device code, not a key', async ({ page }) => {
  const owner = await provisionedUser('botchatgpt');
  await signInAs(page, owner.user);
  // The two routes that reach OpenAI answer here: the console's half of the
  // flow is what this covers; the API's is its own specs'.
  await page.route('**/api/v1/model-providers/chatgpt/login', (route) =>
    route.fulfill({
      json: {
        flowId: 'flow-e2e',
        userCode: 'E2E1-CODE',
        verificationUrl: 'https://auth.openai.com/codex/device',
        intervalSeconds: 1,
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      },
    }),
  );
  let polls = 0;
  await page.route('**/api/v1/model-providers/chatgpt/login/poll', (route) =>
    route.fulfill({ json: { status: ++polls < 2 ? 'pending' : 'connected' } }),
  );

  await page.goto('/settings/model-providers');
  const chatgpt = page.getByTestId('model-provider').filter({ hasText: 'ChatGPT' });
  await expect(chatgpt).toContainText('Not connected');
  await chatgpt.getByRole('button', { name: 'Connect ChatGPT' }).click();

  const dialog = page.getByRole('dialog', { name: 'Connect ChatGPT' });
  await expect(dialog.getByTestId('chatgpt-user-code')).toContainText('E2E1-CODE');
  await expect(dialog.getByRole('link', { name: 'Open sign-in page' })).toHaveAttribute(
    'href',
    'https://auth.openai.com/codex/device',
  );
  await expect(dialog).toContainText('Signed in. Bots on ChatGPT now run on this subscription.');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  await owner.api.dispose();
});
