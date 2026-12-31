import { expect, test } from '@playwright/test';
import { insertBotActivity, insertClosedSessions, query } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A bot's words name the session they are about. What breaks this: a prompt the
 * bot sent with nothing over its next words saying to which session, in either
 * of the chat's views, or a line that no longer opens it beside the chat.
 */
test('names the session a bot wrote to over its words, and opens it beside the chat', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const owner = await provisionedUser('botsessionline');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Jango', provider: 'glm' } })
  ).json()) as { id: string };
  const [{ organizationId, userId }] = await query<{ organizationId: string; userId: string }>(
    `SELECT b."organizationId", m."userId"
       FROM bot b JOIN member m ON m."organizationId" = b."organizationId" WHERE b.id = $1`,
    [bot.id],
  );
  await insertClosedSessions(organizationId, userId, { closed: 0, open: 1 });
  const [session] = await query<{ id: string }>(
    'SELECT id FROM work_session WHERE "organizationId" = $1',
    [organizationId],
  );
  await insertBotActivity(
    bot.id,
    [
      {
        callId: 'a',
        name: 'send_to_session',
        input: { session_id: session.id, text: 'Start with the database races' },
        output: 'Sent the prompt.',
        isError: false,
        rateLimit: null,
        outcome: null,
        sessionId: session.id,
        subagents: null,
        mailDraft: null,
        allowedBy: null,
      },
    ],
    'It is on the races now.',
  );

  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  const words = page.getByText('It is on the races now.');
  const line = page.locator('[data-slot="session-line"]').getByRole('link', { name: /Open 0000/ });
  const standsOverTheWords = async () => {
    await expect(line).toBeVisible();
    const [over, under] = await Promise.all([line.boundingBox(), words.boundingBox()]);
    expect(over?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(under?.y ?? 0);
  };
  await standsOverTheWords();
  await page.getByRole('button', { name: /^Show the bot’s work/ }).click();
  await expect(page.getByText('Start with the database races')).toBeVisible();
  await standsOverTheWords();

  await line.click();
  await expect(page).toHaveURL(new RegExp(`/bots/${bot.id}`));
  await expect(page.locator('main').getByText('Open 0000').nth(1)).toBeVisible();
});
