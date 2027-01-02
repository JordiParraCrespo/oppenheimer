import { expect, test } from '@playwright/test';
import { insertBotActivity } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * An effect a bot played with `play_effect`, in a browser against the real
 * control plane. What breaks this: opening a chat replays the effects in its
 * history, a firework over the screen every time the person comes back. No
 * model runs here, so no call lands live; which calls play as they land is
 * `chat-effects.spec.ts` in the console's unit tests.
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
  outcome: null,
  visual: null,
});

test('opens a chat without replaying the effects in its history', async ({ page }) => {
  const owner = await provisionedUser('boteffect');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Party Bro', provider: 'glm' } })
  ).json()) as { id: string };
  await insertBotActivity(bot.id, [played('old', 'bombs')]);

  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  await expect(page.getByRole('textbox', { name: 'Message Party Bro' })).toBeVisible();
  // Long enough for a replayed effect's first frame.
  await page.waitForTimeout(1500);
  await expect(page.locator('canvas[data-chat-effect]')).toHaveCount(0);
});
