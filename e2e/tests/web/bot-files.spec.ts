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

  // The covers: the soul opens beside the chat too, the memory its own page.
  await editor.getByRole('button', { name: 'Close the file' }).click();
  await panel.getByRole('button', { name: /^Soul/ }).click();
  await page
    .getByRole('region', { name: 'SOUL.md' })
    .getByRole('button', { name: 'Close the file' })
    .click();
  await panel.getByRole('link', { name: /^Memory/ }).click();
  await expect(page).toHaveURL(`/bots/${bot.id}/settings/memory`);
  await page.goBack();
  await panel.getByRole('button', { name: 'Files' }).first().click();
  await row.click();

  // On a phone the file covers the chat, and closing it leads back.
  await page.setViewportSize({ width: 390, height: 664 });
  await expect(text).toBeInViewport();
  await editor.getByRole('button', { name: 'Close the file' }).click();
  await expect(page.locator('[data-slot="chat-face"]')).toBeVisible();
});
