import { expect, type Locator, test } from '@playwright/test';
import { insertBotActivity, insertBotTalk, markOpen, query } from '../../support/db';
import { connectInstallation, createSession, pairHost } from '../../support/sessions';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * What can be done with a message of a bot's chat is on a bar that floats over
 * its corner. What breaks this: a bar that takes a row in the column, one that
 * never shows (to the pointer, the keys or a finger), or one that swallows a
 * press while it is hidden. No model is called: the turns are written straight
 * into the tables.
 */

/** A bot with two finished turns, the second one answering a message of yours. */
async function botWithTwoAnswers(name: string, second = 'The second invoice is ready.') {
  const owner = await provisionedUser(name);
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Jango', provider: 'glm' } })
  ).json()) as { id: string };
  await insertBotActivity(bot.id, [], 'The first invoice is ready.');
  await insertBotActivity(bot.id, [], second);
  // The second turn's activity line becomes the message that opened it.
  await query(
    `UPDATE bot_message SET role = 'user', content = 'And the second one?'
      WHERE "botId" = $1 AND role = 'activity'
        AND "turnId" = (SELECT "turnId" FROM bot_message WHERE "botId" = $1 AND content = $2)`,
    [bot.id, second],
  );
  return { owner, bot };
}

const barOf = (message: Locator) => message.locator('[data-slot="chat-action-bar"]');

/** The bar lies on the message's top edge by this much, so the pointer reaches it. */
const OVERLAP_PX = 2;

/** The bar is over the message's top right corner, whole, and not on its words. */
async function expectOverTheCorner(message: Locator) {
  const [bar, box] = await Promise.all([barOf(message).boundingBox(), message.boundingBox()]);
  if (!bar || !box) throw new Error('the bar or the message has no box');
  expect(Math.abs(bar.y + bar.height - box.y)).toBeLessThanOrEqual(OVERLAP_PX + 1);
  expect(Math.abs(bar.x + bar.width - (box.x + box.width))).toBeLessThanOrEqual(1);
}

test('floats a message’s actions over its corner, and takes no room for them', async ({ page }) => {
  const { owner, bot } = await botWithTwoAnswers('botactionsweb');
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  const message = (text: string) =>
    page.locator('[data-slot="chat-message-actions"]').filter({ hasText: text });
  const answer = message('The second invoice is ready.');
  const asked = message('And the second one?');
  await expect(answer).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(barOf(answer)).toHaveCSS('opacity', '0');
  await expect(barOf(answer)).toHaveCSS('pointer-events', 'none');

  // The message is as tall as its words: nothing is kept under them.
  const [whole, words] = await Promise.all([
    answer.boundingBox(),
    answer.locator('[data-slot="chat-reply"]').boundingBox(),
  ]);
  expect(whole?.height).toBe(words?.height);

  await answer.hover();
  await expect(barOf(answer)).toHaveCSS('opacity', '1');
  await expect(barOf(asked)).toHaveCSS('opacity', '0');
  expect(await answer.boundingBox()).toEqual(whole);
  await expectOverTheCorner(answer);
  // The chat's first message too, right under the room the pane keeps at its top.
  const first = message('The first invoice is ready.');
  await first.hover();
  await expect(barOf(first)).toHaveCSS('opacity', '1');
  await expectOverTheCorner(first);
  await answer.hover();

  // The bar stays while its reactions are open, wherever the pointer is.
  await barOf(answer).getByRole('button', { name: 'React' }).click();
  await page.mouse.move(0, 0);
  await expect(barOf(answer)).toHaveCSS('opacity', '1');
  await page.getByRole('button', { name: 'React with 👍' }).click();
  await expect(answer.getByRole('button', { name: 'Remove reaction 👍' }).last()).toBeVisible();

  // The keys reach it too.
  await barOf(asked).getByRole('button', { name: 'React' }).focus();
  await page.keyboard.press('Tab');
  await expect(barOf(asked).getByRole('button', { name: 'Copy message' })).toBeFocused();
  await expect(barOf(asked)).toHaveCSS('opacity', '1');
});

test('keeps the bar in sight over an answer taller than the pane', async ({ page }) => {
  const lines = Array.from({ length: 60 }, (_, index) => `Line ${index + 1} of the invoice.`);
  const { owner, bot } = await botWithTwoAnswers('botactionslong', lines.join('\n\n'));
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  const last = page.getByText('Line 60 of the invoice.');
  await expect(last).toBeInViewport();
  await last.hover();
  const copy = page
    .locator('[data-slot="chat-message-actions"]')
    .filter({ hasText: 'Line 60 of the invoice.' })
    .getByRole('button', { name: 'Copy reply' });
  await expect(copy).toBeInViewport({ ratio: 1 });
  // Under the bot's face, not behind it, and pressed for real.
  const [bar, face] = await Promise.all([
    copy.boundingBox(),
    page.locator('[data-slot="chat-face"]').boundingBox(),
  ]);
  expect(bar?.y ?? 0).toBeGreaterThan((face?.y ?? 0) + (face?.height ?? Number.POSITIVE_INFINITY));
  await copy.click();
});

test('keeps the bar off the “Steered in” line of a message you jump to', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  const owner = await provisionedUser('botactionssteer');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Jango', provider: 'glm' } })
  ).json()) as { id: string };
  await insertBotTalk(
    bot.id,
    Array.from({ length: 12 }, (_, at) => ({
      ask: `Question ${at}`,
      answer: 'It went through every invoice of the month. '.repeat(20),
    })),
  );
  // Steered into the third turn: your words inside the bot's answer.
  await query(
    `INSERT INTO bot_message ("organizationId", "botId", "conversationId", "turnId", role, content, position, "createdAt")
     SELECT "organizationId", "botId", "conversationId", "turnId", 'user', 'Only the PDF', 2, "createdAt" + interval '2 seconds'
       FROM bot_message WHERE "botId" = $1 AND content = 'Question 2'`,
    [bot.id],
  );
  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  await page
    .getByRole('navigation', { name: 'Messages in this chat' })
    .getByRole('button', { name: 'Only the PDF', exact: true })
    .click();
  const steered = page
    .locator('[data-slot="chat-message-actions"]')
    .filter({ hasText: 'Only the PDF' });
  await expect(steered.getByText('Steered in')).toBeInViewport();
  await steered.getByText('Only the PDF').hover();
  await expect(barOf(steered)).toHaveCSS('opacity', '1');
  await expectOverTheCorner(steered);
});

test('shows the first message’s bar whole beside a session, where no face floats', async ({
  page,
}) => {
  const { owner } = await botWithTwoAnswers('botactionsside');
  const hostId = await pairHost(owner.api, 'Quiet box');
  const sessionId = await createSession(owner.api, hostId, await connectInstallation(owner.api));
  await markOpen(sessionId);
  await signInAs(page, owner.user);
  await page.goto(`/sessions/${sessionId}`);
  await page.getByRole('button', { name: 'Show side pane' }).click();
  const pane = page.getByRole('complementary', { name: 'Side pane' });
  await pane.getByRole('button', { name: 'Side chats' }).click();
  await pane.getByRole('button', { name: 'A bot' }).click();
  await pane.getByRole('option', { name: /Jango/ }).click();
  const first = pane
    .locator('[data-slot="chat-message-actions"]')
    .filter({ hasText: 'The first invoice is ready.' });
  await first.hover();
  await expect(barOf(first)).toHaveCSS('opacity', '1');
  await expect(barOf(first)).toBeInViewport({ ratio: 1 });
  await expectOverTheCorner(first);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('shows the bar of the message you tap', async ({ page }) => {
    const { owner, bot } = await botWithTwoAnswers('botactionstouch');
    await signInAs(page, owner.user);
    await page.goto(`/bots/${bot.id}`);
    const first = page
      .locator('[data-slot="chat-message-actions"]')
      .filter({ hasText: 'The first invoice is ready.' });
    await expect(barOf(first)).toHaveCSS('opacity', '0');
    await first.getByText('The first invoice is ready.').tap();
    await expect(barOf(first)).toHaveCSS('opacity', '1');
    await barOf(first).getByRole('button', { name: 'React' }).tap();
    await expect(page.getByRole('button', { name: 'React with 👍' })).toBeVisible();
  });
});
