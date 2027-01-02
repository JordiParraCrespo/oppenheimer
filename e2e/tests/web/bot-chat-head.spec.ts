import { expect, test } from '@playwright/test';
import { insertBotRoutine, insertBotTalk } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * The bot's face over its chat, and the panel it opens. What breaks this: a
 * face that does not switch the panel or forgets the choice, the panel's face
 * and tabs scrolling away with its list, a phone that opens on the panel
 * rather than the chat, a focus left nowhere as the panel opens or closes, no
 * way to the sidebar while it covers the chat, a first message under the face,
 * or a copy that failed after the panel closed and said nothing.
 */
test("a bot's face opens its panel, whose top stays while the list scrolls", async ({ page }) => {
  // Tall enough for the list to scroll alone (520px), too short for its last row.
  await page.setViewportSize({ width: 1440, height: 528 });
  const owner = await provisionedUser('bothead');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  await insertBotTalk(bot.id, [{ ask: 'Hello', answer: 'Hi there' }]);
  for (const name of ['Morning digest', 'Nightly check', 'Weekly summary', 'Monthly review'])
    await insertBotRoutine(bot.id, name, 'Go through it.');
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);

  const face = page.locator('[data-slot="chat-face"]');
  const panel = page.getByRole('complementary', { name: 'Activity' });
  const last = panel.getByText('Nothing has reached the bot yet.');
  await expect(face).toHaveAttribute('aria-expanded', 'true');
  await expect(last).toBeAttached();
  await expect(last).not.toBeInViewport();
  const name = panel.getByRole('heading', { name: 'Juno' });
  const tab = panel.getByRole('button', { name: 'Permissions' });
  const top = [await name.boundingBox(), await tab.boundingBox()];
  await panel.getByText('Morning digest').hover();
  await page.mouse.wheel(0, 2000);
  await expect(last).toBeInViewport({ ratio: 1 });
  expect([await name.boundingBox(), await tab.boundingBox()]).toEqual(top);

  await face.click();
  await expect(panel).toBeHidden();
  await page.reload();
  await expect(face).toHaveAttribute('aria-expanded', 'false');
  await face.click();
  await expect(panel).toBeVisible();

  // The first message starts clear of the face.
  const faceBox = await face.boundingBox();
  const firstBox = await page.locator('[data-slot="chat-user-message"]').first().boundingBox();
  if (!faceBox || !firstBox) throw new Error('the face or the first message has no box');
  expect(firstBox.y).toBeGreaterThanOrEqual(faceBox.y + faceBox.height);

  // Its menu's copy fails once the panel is closed: the chat says it.
  let refuse = () => {};
  const refused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  await page.route('**/api/v1/bots/*/duplicate', async (route) => {
    await refused;
    await route.fulfill({ status: 500, json: { code: 'X', detail: 'down' } });
  });
  await panel.getByRole('button', { name: 'Bot options' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await face.click();
  await expect(panel).toBeHidden();
  refuse();
  await expect(page.getByRole('alert')).toBeInViewport();
  await face.click();

  // Narrower than both need: the panel covers the chat, and is asked for.
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(panel).toBeHidden();
  await face.click();
  await expect(face).toBeHidden();
  await panel.getByRole('button', { name: "Hide Juno's panel" }).click();
  await expect(face).toBeFocused();

  await page.setViewportSize({ width: 390, height: 664 });
  await expect(panel).toBeHidden();
  await expect(page.getByText('Hi there')).toBeVisible();
  await face.click();
  await expect(page.getByText('Hi there')).toBeHidden();
  const hide = panel.getByRole('button', { name: "Hide Juno's panel" });
  await expect(hide).toBeFocused();
  await panel.getByRole('button', { name: 'Toggle sidebar' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await hide.click();
  await expect(page.getByText('Hi there')).toBeVisible();
  await expect(face).toBeFocused();

  // Inside Sessions the bar of tabs holds the toggle and the wrench, the face under it.
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(`/sessions/bots/${bot.id}`);
  await expect(face).toBeVisible();
  await expect(page.getByRole('button', { name: /Show the bot’s work/ })).toHaveCount(1);
  await expect(page.locator('[data-slot="chat-floating-head"]').getByRole('button')).toHaveCount(1);
});
