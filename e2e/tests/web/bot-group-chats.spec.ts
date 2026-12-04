import { expect, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A group chat in a browser, against the real control plane and its worker:
 * made from the Employees sidebar with two bots picked in answer order, a
 * line that names one with the `@` menu, that member's answer arriving in
 * the room without a reload (its words, or the line saying why it could
 * not answer), then renamed and deleted from the room's menu. Who answers
 * and in which order is the API's spec (`tests/api/bot-group-chats.spec.ts`).
 */

// Real models answer here, and a turn can take minutes.
test.describe.configure({ timeout: 900_000 });

test('a group chat from New group chat to Delete', async ({ page }) => {
  const owner = await provisionedUser('botroomweb');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  for (const name of ['Ada', 'Bea']) {
    await owner.api.post('/api/v1/bots', { data: { name, provider: 'glm' } });
  }
  await signInAs(page, owner.user);
  await page.getByRole('link', { name: 'Employees', exact: true }).click();
  await expect(page.getByText('No group chats yet.')).toBeVisible();

  // New group chat: a name and two bots; one alone is refused in the form.
  await page.getByRole('button', { name: 'New group chat' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New group chat' });
  await dialog.getByLabel('Name').fill('Launch');
  const add = async (name: string) => {
    await dialog.getByRole('button', { name: 'Add a bot' }).click();
    await page.getByRole('option', { name: new RegExp(`^${name}`) }).click();
  };
  await add('Bea');
  await dialog.getByRole('button', { name: 'Create group chat' }).click();
  await expect(
    dialog.getByRole('alert').or(dialog.locator('[data-slot=field-error]')),
  ).toBeVisible();
  await add('Ada');
  await dialog.getByRole('button', { name: 'Create group chat' }).click();
  await expect(page).toHaveURL(/\/bots\/group-chats\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Everyone reads the room')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Launch' })).toBeVisible();

  // A line naming Ada through the @ menu; her answer arrives on its own.
  const field = page.getByRole('textbox', { name: 'Message Launch' });
  await field.fill('@ad');
  await page.getByRole('option', { name: 'Mention Ada' }).click();
  await field.press('End');
  await field.pressSequentially('what is the status?');
  await field.press('Enter');
  await expect(page.getByText('@Ada what is the status?')).toBeVisible();
  await expect(page.locator('[data-kind]').filter({ hasText: 'Ada' }).first()).toBeVisible({
    timeout: 720_000,
  });

  // Renamed from the room's menu; the bar and the sidebar follow.
  await page.getByRole('button', { name: 'Group chat actions' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename group chat' });
  await rename.getByLabel('Name').fill('Launch week');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('link', { name: 'Launch week' })).toBeVisible();

  // Deleted once nobody is answering: the reader lands on Employees.
  await expect(page.getByText(/answering…$/)).toHaveCount(0, { timeout: 720_000 });
  await page.getByRole('button', { name: 'Group chat actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete group chat' }).click();
  await page
    .locator('[role=dialog],[role=alertdialog]')
    .getByRole('button', { name: 'Delete group chat' })
    .click();
  await expect(page).toHaveURL(/\/bots(\/[0-9a-f-]{36})?$/);
  await expect(page.getByText('No group chats yet.')).toBeVisible();
  await owner.api.dispose();
});
