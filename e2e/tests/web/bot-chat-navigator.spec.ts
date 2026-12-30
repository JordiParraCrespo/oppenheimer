import { expect, test } from '@playwright/test';
import { insertBotTalk } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * Your messages to a bot as marks in the chat's margin, over a conversation
 * longer than the window the API answers with. What breaks this: a strip with
 * no height or drawn over the messages, a press that leaves the chat where it
 * was, puts the message behind the bot's face, or that the chat's follow pulls back to its end, older messages that
 * come in without their marks, a tall strip that
 * takes the wheel from the chat, or a strip left on a chat with no margin.
 */
test('the marks in a bot’s chat preview its messages and jump to them', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  const owner = await provisionedUser('botmarks');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Jango', provider: 'glm' } })
  ).json()) as { id: string };
  const count = 70;
  await insertBotTalk(
    bot.id,
    Array.from({ length: count }, (_, at) => ({
      ask: `Question ${at}`,
      answer: `Answer **${at}**\n\n${'It went through every invoice of the month. '.repeat(8)}`,
    })),
  );
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);

  const strip = page.getByRole('navigation', { name: 'Messages in this chat' });
  const mark = (at: number) => strip.getByRole('button', { name: `Question ${at}`, exact: true });
  const message = (at: number) =>
    page.locator('[data-slot="chat-user-message"]').getByText(`Question ${at}`, { exact: true });
  await expect(mark(count - 1)).toHaveAttribute('aria-current', 'location');
  // Beside the messages, never over them.
  const stripBox = await strip.boundingBox();
  const chatBox = await page.locator('[data-slot="chat-transcript"]').boundingBox();
  if (!stripBox || !chatBox) throw new Error('the strip or the chat has no box');
  expect(stripBox.x + stripBox.width).toBeLessThanOrEqual(chatBox.x);

  await mark(count - 9).hover();
  await expect(page.locator('[data-slot="chat-navigator-card"]')).toContainText(
    `Question ${count - 9}Answer ${count - 9}`,
  );
  await mark(count - 9).click();
  await expect(mark(count - 9)).toHaveAttribute('aria-current', 'location');
  await expect(message(count - 9)).toBeInViewport();
  // Under the bot's face, not behind it.
  const faceBox = await page.locator('[data-slot="chat-face"]').boundingBox();
  const landed = await message(count - 9).boundingBox();
  if (!faceBox || !landed) throw new Error('the face or the message has no box');
  expect(landed.y).toBeGreaterThanOrEqual(faceBox.y + faceBox.height);
  await expect(message(count - 1)).not.toBeInViewport();

  // The oldest message the chat has read: going there reads the ones before
  // it, which gain their marks, and the reader stays on it.
  await expect(mark(0)).toHaveCount(0);
  const oldest = strip.getByRole('button').first();
  const read = Number((await oldest.getAttribute('aria-label'))?.replace('Question ', ''));
  await oldest.click();
  await expect(mark(0)).toHaveCount(1);
  await expect(strip.getByRole('button')).toHaveCount(count);
  await expect(message(read)).toBeInViewport();
  await expect(mark(read)).toHaveAttribute('aria-current', 'location');

  // A strip taller than its pane leaves the wheel to the chat, and follows it.
  await page.setViewportSize({ width: 1920, height: 500 });
  await mark(count - 9).click();
  const chatTop = () =>
    page
      .locator('[data-slot="chat-transcript"]')
      .evaluate((chat) => chat.closest('.overflow-y-auto')?.scrollTop ?? 0);
  const before = await chatTop();
  await page.mouse.wheel(0, -900);
  await expect.poll(chatTop).toBeLessThanOrEqual(before - 900);
  await expect(strip.locator('[aria-current]')).toBeInViewport();

  // Pressing the first mark in view, over and over, gets to the oldest message.
  const firstInView = () =>
    strip.evaluate((nav) => {
      const top = nav.getBoundingClientRect().top;
      const marks = Array.from(nav.querySelectorAll('button'));
      const first = marks.find((button) => button.getBoundingClientRect().top >= top);
      return first?.getAttribute('aria-label') ?? '';
    });
  await expect(async () => {
    await strip.getByRole('button', { name: await firstInView(), exact: true }).click();
    await expect(mark(0)).toHaveAttribute('aria-current', 'location', { timeout: 200 });
  }).toPass();

  await page.setViewportSize({ width: 900, height: 800 });
  await expect(strip).toBeHidden();
});
