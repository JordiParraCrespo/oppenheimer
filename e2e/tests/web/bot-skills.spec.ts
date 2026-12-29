import { expect, type Page, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A bot's skills in a browser, against the real control plane: a skill added on
 * its Settings tab is on the server, edits and deletes there, and its command
 * is offered by the chat's `/` menu, which writes it into the composer for its
 * input. What a turn does with a command is the API's integration spec, since a
 * real model is not run here.
 */
test("a bot's skill from its Skills tab to the chat's / menu", async ({ page }) => {
  const owner = await provisionedUser('botskills');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  await signInAs(page, owner.user);

  await page.goto(`/bots/${bot.id}/settings/skills`);
  await expect(page.getByText(/No skills yet/)).toBeVisible();

  // The skills Oppenheimer gives every bot are listed under the bot's own,
  // to read and never to change: no edit or delete.
  await expect(page.getByText('Built in · 2')).toBeVisible();
  const guide = skillRow(page, '/oppenheimer');
  await expect(guide.getByText('Only the bot uses it')).toBeVisible();
  await expect(skillRow(page, '/recap')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit /oppenheimer' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete /oppenheimer' })).toHaveCount(0);
  // The whole row opens it, its far end included.
  const box = await guide.boundingBox();
  if (!box) throw new Error('the built-in skill has no row');
  await guide.click({ position: { x: box.width - 40, y: box.height / 2 } });
  const builtIn = page.getByRole('dialog', { name: '/oppenheimer' });
  await expect(
    builtIn.getByText('Built into Oppenheimer, read-only', { exact: false }),
  ).toBeVisible();
  await expect(builtIn.getByText('read_oppenheimer_docs').first()).toBeVisible();
  await expect(builtIn.getByRole('textbox')).toHaveCount(0);
  await builtIn.getByRole('button', { name: 'Close' }).last().click();
  await expect(builtIn).toBeHidden();

  // Added through the dialog, the name typed into the shape of a command.
  await page.getByRole('button', { name: 'Add skill' }).click();
  const dialog = page.getByRole('dialog', { name: 'New skill' });
  await dialog.getByLabel('Name').fill('Release Notes');
  await expect(dialog.getByLabel('Name')).toHaveValue('release-notes');
  await expect(dialog.getByText('You run it as /release-notes.')).toBeVisible();
  await dialog.getByLabel('Description').fill('Writes release notes from the merged pull requests');
  await dialog.getByLabel('Instructions').fill('1. List the merged pull requests.\n2. Group them.');
  await dialog.getByRole('button', { name: 'Save skill' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('/release-notes')).toBeVisible();

  const saved = (await (await owner.api.get(`/api/v1/bots/${bot.id}/skills`)).json()) as {
    name: string;
    body: string;
    userInvocable: boolean;
    modelInvocable: boolean;
  }[];
  expect(saved).toEqual([
    expect.objectContaining({
      name: 'release-notes',
      body: '1. List the merged pull requests.\n2. Group them.',
      userInvocable: true,
      modelInvocable: true,
    }),
  ]);

  // A second skill of that name is refused, in words.
  await page.getByRole('button', { name: 'Add skill' }).click();
  const again = page.getByRole('dialog', { name: 'New skill' });
  await again.getByLabel('Name').fill('release-notes');
  await again.getByLabel('Description').fill('Twice');
  await again.getByLabel('Instructions').fill('Twice.');
  await again.getByRole('button', { name: 'Save skill' }).click();
  await expect(again.getByText('This bot already has a skill with that name')).toBeVisible();
  await again.getByRole('button', { name: 'Cancel' }).click();

  // Edited: only the bot uses it now, and the row says so.
  await page.getByRole('button', { name: 'Edit /release-notes' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit /release-notes' });
  await edit.getByRole('checkbox', { name: 'I can run it from the chat with its command' }).click();
  await edit.getByRole('button', { name: 'Save skill' }).click();
  await expect(edit).toBeHidden();
  await expect(skillRow(page, '/release-notes').getByText('Only the bot uses it')).toBeVisible();

  // ...so the chat's menu does not offer it, only the built-in /goal;
  // turned back on, it does.
  await page.goto(`/bots/${bot.id}`);
  const composer = page.getByRole('textbox', { name: 'Message Juno' });
  await composer.fill('/');
  const offered = page.getByRole('listbox', { name: 'Commands and skills you can run' });
  await expect(offered.getByRole('option', { name: 'Use /goal' })).toBeVisible();
  await expect(offered.getByRole('option', { name: 'Use /release-notes' })).toBeHidden();
  await owner.api.patch(`/api/v1/bots/${bot.id}/skills/${await skillId(owner, bot.id)}`, {
    data: { userInvocable: true },
  });
  await page.reload();
  await composer.fill('/rel');
  const menu = page.getByRole('listbox', { name: 'Commands and skills you can run' });
  await expect(menu.getByRole('option', { name: 'Use /release-notes' })).toBeVisible();
  await composer.press('Enter');
  await expect(composer).toHaveValue('/release-notes ');
  await expect(menu).toBeHidden();

  // Deleted, it leaves the tab and the menu.
  await page.goto(`/bots/${bot.id}/settings/skills`);
  await page.getByRole('button', { name: 'Delete /release-notes' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete /release-notes?' });
  await confirm.getByRole('button', { name: 'Delete /release-notes' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText(/No skills yet/)).toBeVisible();
});

/** A skill's row on the Skills tab, found by its command. */
function skillRow(page: Page, command: string) {
  return page.locator('[data-slot="settings-list-row"]', { hasText: command });
}

async function skillId(
  owner: Awaited<ReturnType<typeof provisionedUser>>,
  botId: string,
): Promise<string> {
  const [skill] = (await (await owner.api.get(`/api/v1/bots/${botId}/skills`)).json()) as {
    id: string;
  }[];
  if (!skill) throw new Error('no skill');
  return skill.id;
}
