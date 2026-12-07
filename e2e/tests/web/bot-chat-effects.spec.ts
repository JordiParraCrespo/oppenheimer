import { expect, test } from '@playwright/test';
import { insertBotActivity } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * An effect a bot played with `play_effect`, in a browser against the real
 * control plane. What breaks this: opening a chat replays the effects in its
 * history, or a call that lands while the chat is open plays nothing (the
 * step's name or input lost between the stored step and the console). How a
 * turn comes to store the call is the API's unit spec; no model runs here,
 * so the live step is written to the database and read on the chat's next
 * read, as a refocused window reads it.
 */
const played = (callId: string, effect: string) => ({
  callId,
  name: 'play_effect',
  input: { effect },
  output: `Played ${effect} for the person.`,
  isError: false,
  sessionId: null,
  subagents: null,
  allowedBy: null,
  mailDraft: null,
  rateLimit: null,
  visual: null,
});

test('plays an effect that lands while the chat is open, never one from its history', async ({
  page,
}) => {
  const owner = await provisionedUser('boteffect');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Party Bro', provider: 'glm' } })
  ).json()) as { id: string };
  await insertBotActivity(bot.id, [played('old', 'bombs')]);

  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  await expect(page.getByText('Party Bro').first()).toBeVisible();
  const effect = page.locator('canvas[data-chat-effect]');
  // The history's bombs stay history.
  await page.waitForTimeout(1000);
  await expect(effect).toHaveCount(0);

  await insertBotActivity(bot.id, [played('new', 'confetti')]);
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('canvas[data-chat-effect="confetti"]')).toHaveCount(1);
  // It leaves the screen on its own.
  await expect(effect).toHaveCount(0, { timeout: 10_000 });
});
