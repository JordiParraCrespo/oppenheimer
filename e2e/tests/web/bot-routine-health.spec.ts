import { expect, test } from '@playwright/test';
import {
  insertBotMailRoutine,
  insertRoutineRun,
  insertWatchedGmailAccount,
} from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * Why a mail routine was quiet, on its card, against the real
 * control plane: the Gmail account it waits on says it is disconnected, apart
 * from the runs, and each recent run says whether it ran and how it ended for
 * the owner, a skip with its reason, and an Inbox notice that was
 * refused as not delivered. The runs, the turns and the account are seeded:
 * the stack runs no Google and no model. The account is revoked because the
 * stack's own poll reads an active one within a minute and, unable to open its
 * placeholder token, records it failing. What breaks this: a failing
 * account drawn as fine, a quiet run and a skip drawn alike, or a refused
 * notice drawn as sent.
 */
test('a mail routine says how its account is doing and how each run ended', async ({ page }) => {
  const owner = await provisionedUser('routinehealth');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  const account = await insertWatchedGmailAccount(bot.id, owner.userId, 'Work', 'revoked', {
    checkedAt: minutesAgo(30),
  });
  const routine = await insertBotMailRoutine(bot.id, 'Shipment watch', account, 'from:carrier');
  const step = (name: string, isError: boolean) => ({
    callId: crypto.randomUUID(),
    name,
    input: {},
    output: isError ? 'refused' : 'ok',
    isError,
  });
  await insertRoutineRun(routine, {
    at: minutesAgo(50),
    messages: [{ role: 'activity', steps: [step('nothing_to_report', false)] }],
  });
  await insertRoutineRun(routine, { at: minutesAgo(40), skipReason: 'workspace_rate_limited' });
  await insertRoutineRun(routine, {
    at: minutesAgo(35),
    messages: [
      { role: 'activity', steps: [step('notify', true)] },
      { role: 'assistant', content: 'The shipment moved to Lyon.' },
    ],
  });
  await signInAs(page, owner.user);

  await page.goto(`/bots/${bot.id}/settings/routines`);
  const card = page.locator('[data-slot="routine-card"]').filter({ hasText: 'Shipment watch' });
  const details = card.locator('[data-slot="routine-card-details"]');
  await expect(details).toContainText('Gmail · Work');
  await expect(details).toContainText(
    'Disconnected: reconnect it in Settings → Mail. No mail is being checked.',
  );
  await expect(details).not.toContainText('Checked');
  await expect(details).toContainText('Ran, nothing to tell you');
  await expect(details).toContainText('Skipped: the workspace’s hourly limit');
  await expect(details).toContainText('Ran and wrote in the chat · Inbox notice not delivered');
  await expect(details).not.toContainText('Inbox notice sent');
  // Nothing of what the bot wrote reaches the card.
  await expect(details).not.toContainText('Lyon');

  // The API says the same, each answer on its own field.
  const {
    data: [stored],
  } = (await (await owner.api.get(`/api/v1/bots/${bot.id}/routines`)).json()) as {
    data: {
      recentRuns: {
        status: string;
        skipReason: string | null;
        report: string | null;
        notice: string | null;
      }[];
    }[];
  };
  expect(stored.recentRuns).toEqual([
    expect.objectContaining({ status: 'completed', report: 'replied', notice: 'failed' }),
    expect.objectContaining({
      status: 'skipped',
      skipReason: 'workspace_rate_limited',
      report: null,
    }),
    expect.objectContaining({ status: 'completed', report: 'quiet', notice: null }),
  ]);
  const [gmail] = (await (await owner.api.get('/api/v1/mail/gmail/connections')).json()) as {
    watch: { state: string; failure: string | null };
  }[];
  expect(gmail.watch).toMatchObject({ state: 'disconnected' });
});
