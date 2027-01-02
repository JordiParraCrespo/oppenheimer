import { expect, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A bot's files, edited beside its chat against the real API. What breaks
 * this: a Files tab or an editor that does not load, text that is not there
 * after a reload, signs hidden on the screen that the file loses, or a revert
 * that does not come back.
 */
test("a bot's file is edited beside its chat, and reverted", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = await provisionedUser('botfiles');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);

  const panel = page.getByRole('complementary', { name: 'Activity' });
  const row = panel.getByRole('button', { name: 'INSTRUCTIONS.md' });
  await panel.getByRole('button', { name: 'Files' }).click();
  await row.click();
  const editor = page.getByRole('region', { name: 'INSTRUCTIONS.md' });
  const text = editor.getByRole('textbox', { name: 'INSTRUCTIONS.md' });
  await text.click();
  await editor.getByRole('button', { name: 'Heading 1' }).click();
  await page.keyboard.type('Job');
  await page.keyboard.press('Enter');
  await editor.getByRole('button', { name: 'Bulleted list' }).click();
  await page.keyboard.type('Watch the nightly builds.');
  await expect(text).not.toContainText('#');
  await expect(editor.getByText('Unsaved changes')).toBeVisible();

  // Closed and reloaded before it was saved: the row says so, and the text is there.
  await editor.getByRole('button', { name: 'Close the file' }).click();
  await expect(row).toBeFocused();
  await page.reload();
  await panel.getByRole('button', { name: 'Files' }).click();
  await expect(row).toContainText('Unsaved changes');
  await row.click();
  await expect(text).toContainText('Watch the nightly builds.');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByText('Saved · revision 2')).toBeVisible();
  const files = await owner.api.get(`/api/v1/bots/${bot.id}/documents`);
  expect(JSON.stringify(await files.json())).toContain('# Job\\n\\n- Watch the nightly builds.');

  await editor.getByRole('button', { name: 'More about this file' }).click();
  await page.getByRole('menuitem', { name: 'Revision 1' }).click();
  await editor.getByRole('button', { name: 'Revert to this revision' }).click();
  await expect(editor.getByText('Saved · revision 3')).toBeVisible();
  await expect(text).not.toContainText('Watch');

  // The covers: the soul and the memory open beside the chat too.
  await editor.getByRole('button', { name: 'Close the file' }).click();
  await panel.getByRole('button', { name: /^Soul/ }).click();
  await page
    .getByRole('region', { name: 'SOUL.md' })
    .getByRole('button', { name: 'Close the file' })
    .click();
  await panel.getByRole('button', { name: /^Memory/ }).click();
  const memory = page.getByRole('region', { name: 'MEMORY.md' });
  await memory.getByRole('button', { name: 'Close the file' }).click();
  await row.click();

  // On a phone the file covers the chat, and closing it leads back.
  await page.setViewportSize({ width: 390, height: 664 });
  await expect(text).toBeInViewport();
  await editor.getByRole('button', { name: 'Close the file' }).click();
  await expect(page.locator('[data-slot="chat-face"]')).toBeVisible();
});

/**
 * The memory typed as a document, over facts the API keeps apart. What breaks
 * this: a line that does not reach its fact, a line left in the draft after a
 * save, or a fact the bot changed meanwhile written over without a word.
 */
test("a bot's memory is edited as a document", async ({ page }) => {
  // It opens the page five times, over half the usual minute on an idle machine.
  test.slow();
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = await provisionedUser('botmemory');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  const memoryUrl = `/api/v1/bots/${bot.id}/memory`;
  const read = async () =>
    (await (await owner.api.get(memoryUrl)).json()) as {
      id: string;
      content: string;
      tier: string;
    }[];
  for (const content of ['Ships on Fridays.', 'Likes small changes.'])
    await owner.api.post(memoryUrl, { data: { content } });
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);

  const open = async () => {
    await page.getByRole('button', { name: 'Files' }).click();
    await page.getByRole('button', { name: /^Memory/ }).click();
  };
  await open();
  const editor = page.getByRole('region', { name: 'MEMORY.md' });
  const lines = editor.getByRole('textbox');
  const linesNow = () =>
    lines.evaluateAll((all) => all.map((line) => (line as HTMLTextAreaElement).value));
  await expect(lines).toHaveCount(2);
  await lines.first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Reviews in the morning.');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(', never later.');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(editor.getByText('Saved · 3 facts')).toBeVisible();
  const after = await read();
  expect(after.map(({ content }) => content)).toEqual([
    'Reviews in the morning.',
    'Likes small changes.',
    'Ships on Fridays, never later.',
  ]);

  // A line typed at the end is still there once the file is opened again, under what the bot learns meanwhile.
  await lines.last().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Rests on Sundays.');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(editor.getByText('Saved · 4 facts')).toBeVisible();
  await owner.api.post(memoryUrl, { data: { content: 'Learned meanwhile.' } });
  await page.reload();
  await open();
  await expect(lines).toHaveCount(5);
  expect(await linesNow()).toEqual([
    'Learned meanwhile.',
    'Likes small changes.',
    'Reviews in the morning.',
    'Ships on Fridays, never later.',
    'Rests on Sundays.',
  ]);
  for (const { id, content } of await read())
    if (['Learned meanwhile.', 'Rests on Sundays.'].includes(content))
      await owner.api.delete(`${memoryUrl}/${id}`);
  await page.reload();
  await open();
  await expect(lines).toHaveCount(3);

  // The same fact changes elsewhere before the save: nothing is written until the person says whose words stay.
  const shipping = after[2]?.id;
  await lines.last().fill('Ships on Mondays.');
  await owner.api.patch(`${memoryUrl}/${shipping}`, { data: { content: 'Ships on Tuesdays.' } });
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByRole('alert')).toContainText('A fact you changed reads differently now');
  await expect(editor.getByText('Now reads: “Ships on Tuesdays.”')).toBeVisible();
  expect((await read())[2]?.content).toBe('Ships on Tuesdays.');
  await editor.getByRole('button', { name: 'Save mine' }).click();
  await expect(editor.getByText('Saved · 3 facts')).toBeVisible();
  expect((await read())[2]?.content).toBe('Ships on Mondays.');

  // Or the bot's words are taken, which leaves nothing to save.
  await lines.last().fill('Ships on Sundays.');
  await owner.api.patch(`${memoryUrl}/${shipping}`, { data: { content: 'Ships on Wednesdays.' } });
  await editor.getByRole('button', { name: 'Save' }).click();
  await editor.getByRole('button', { name: 'Use the new ones' }).click();
  await expect(lines.last()).toHaveValue('Ships on Wednesdays.');
  await expect(editor.getByText('Saved · 3 facts')).toBeVisible();

  // A line goes to the other part and stays there.
  await lines.last().click();
  await editor.getByRole('button', { name: 'Noted along the way' }).click();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(editor.getByText('Saved · 3 facts')).toBeVisible();
  expect((await read()).find(({ id }) => id === shipping)?.tier).toBe('log');

  // A line moved among others there is where it was put when the file is opened again.
  await owner.api.post(memoryUrl, { data: { content: 'Deploys go through dev.', tier: 'log' } });
  await page.reload();
  await open();
  await expect(lines).toHaveCount(4);
  await expect(lines.last()).toHaveValue('Ships on Wednesdays.');
  await lines.first().click();
  await editor.getByRole('button', { name: 'Noted along the way' }).click();
  const placed = await linesNow();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(editor.getByText('Saved · 4 facts')).toBeVisible();
  await page.reload();
  await open();
  await expect(lines).toHaveCount(4);
  expect(await linesNow()).toEqual(placed);

  const menu = editor.getByRole('button', { name: 'More about this file' });
  await menu.click();
  await page.getByRole('menuitemcheckbox', { name: 'Learn automatically' }).click();
  await expect
    .poll(
      async () => (await (await owner.api.get(`/api/v1/bots/${bot.id}`)).json()).learnAutomatically,
    )
    .toBe(false);
  await page.keyboard.press('Escape');
  await menu.click();
  await page.getByRole('menuitem', { name: 'Clear all…' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Clear all' }).click();
  await expect(editor.getByText('Saved · 0 facts')).toBeVisible();
  expect(await read()).toEqual([]);
});

/**
 * A skill as a file, against the real API. What breaks this: a new skill that
 * is not the bot's once saved, or is saved twice, a skill the bot wrote
 * meanwhile written over, or one archived that is still listed.
 */
test("a bot's skill is written, changed and archived as a file", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = await provisionedUser('botskillfile');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  const url = `/api/v1/bots/${bot.id}/skills`;
  const read = async () =>
    (await (await owner.api.get(url)).json()) as {
      id: string;
      name: string;
      description: string;
      body: string;
      archivedAt: string | null;
      userInvocable: boolean;
      modelInvocable: boolean;
    }[];
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);

  const panel = page.getByRole('complementary', { name: 'Activity' });
  await panel.getByRole('button', { name: 'Files' }).click();
  await panel.getByRole('button', { name: 'New skill' }).click();
  const editor = page.getByRole('region', { name: 'New skill' });
  await expect(editor.getByText('Not saved yet')).toBeVisible();
  await editor.getByRole('textbox').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await editor.getByRole('button', { name: 'Heading 1' }).click();
  await page.keyboard.type('Release notes');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Write what the skill is for under its name')).toBeVisible();
  await page.keyboard.type('Writes the notes of a release');
  await page.keyboard.press('Enter');
  await editor.getByRole('button', { name: 'Numbered list' }).click();
  await page.keyboard.type('List the merged work.');
  await page.keyboard.press('ControlOrMeta+s');

  // Saved, it is the bot's, and the cursor is where it was.
  const file = page.getByRole('region', { name: 'release-notes' });
  await expect(file.getByText('Saved · revision 1')).toBeVisible();
  await page.keyboard.type(' Twice.');
  await page.keyboard.press('ControlOrMeta+s');
  await expect(file.getByText('Saved · revision 2')).toBeVisible();
  const [skill, ...others] = await read();
  expect(others).toEqual([]);
  expect(skill).toMatchObject({
    name: 'release-notes',
    description: 'Writes the notes of a release',
    body: '1. List the merged work. Twice.',
  });

  // Written elsewhere while it is open: refused, then read again.
  await owner.api.patch(`${url}/${skill?.id}`, { data: { body: '1. Written elsewhere.' } });
  await page.keyboard.type(' Mine.');
  await file.getByRole('button', { name: 'Save' }).click();
  await expect(file.getByText(/^release-notes was saved .* is at revision 3 now/)).toBeVisible();
  await expect(file.getByRole('textbox')).toContainText('Mine.');
  await file.getByRole('button', { name: 'Reload' }).click();
  await expect(file.getByRole('textbox')).toContainText('Written elsewhere.');

  await file.getByRole('button', { name: 'More about this file' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(file.getByText('Juno does not use this skill')).toBeVisible();
  expect((await read())[0]?.archivedAt).not.toBeNull();

  // Back in use, run by the person alone, reached from another file, and deleted.
  await file.getByRole('button', { name: 'Restore' }).click();
  await expect(file.getByText('Juno does not use this skill')).toHaveCount(0);
  await file.getByRole('button', { name: 'Close the file' }).click();
  await expect(panel.getByRole('button', { name: /^release-notes/ })).toBeVisible();
  await panel.getByRole('button', { name: 'INSTRUCTIONS.md' }).click();
  await page.getByRole('button', { name: 'INSTRUCTIONS.md' }).last().click();
  await page.getByRole('menuitemradio', { name: 'release-notes' }).click();
  await file.getByRole('button', { name: 'More about this file' }).click();
  await page.getByRole('menuitemradio', { name: 'Only you' }).click();
  await expect(file.getByText('when you run it with /release-notes')).toBeVisible();
  expect((await read())[0]).toMatchObject({ userInvocable: true, modelInvocable: false });
  await page.getByRole('menuitem', { name: 'Delete…' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete /release-notes' })
    .click();
  await expect(file).toHaveCount(0);
  await expect(panel.getByText('None yet.')).toBeVisible();
  expect(await read()).toEqual([]);
});
