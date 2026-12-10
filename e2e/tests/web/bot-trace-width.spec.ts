import { expect, test } from '@playwright/test';
import { insertBotActivity } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

const REASON =
  'Auto-approved: This read-only lookup checks a branch’s commit SHA in your designated working repository without launching a session or changing anything.';

/**
 * A step that ran without its card says why on its line ("Auto-approved: …"),
 * and that reason is a sentence. What breaks this: the trace's meta set not to
 * shrink, so the sentence pushed the chat wider than its pane (a sideways
 * scrollbar under the transcript) and squeezed the step's own name to nothing;
 * or a cap on the meta that cuts a short one (a rate limit's time) the line
 * had room for.
 */
test('a long auto-approval reason stays inside the chat column, and a short meta is not cut', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 800 });
  const owner = await provisionedUser('bottracewidth');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Jango', provider: 'glm' } })
  ).json()) as { id: string };
  await insertBotActivity(bot.id, [
    {
      callId: 'a',
      name: 'update_task',
      input: {},
      output: 'ok',
      isError: false,
      rateLimit: null,
      sessionId: null,
      subagents: null,
      mailDraft: null,
      allowedBy: REASON,
    },
  ]);
  await insertBotActivity(bot.id, [
    {
      callId: 'b',
      name: 'archive_mail',
      input: { account: 'me@example.com', thread_ids: ['t1'] },
      output: 'MAIL_008: Gmail is limiting our requests.',
      isError: false,
      rateLimit: { system: 'Gmail', resetAt: '2026-11-02T10:02:00.000Z' },
      sessionId: null,
      subagents: null,
      mailDraft: null,
      allowedBy: null,
    },
  ]);

  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  await page.getByRole('button', { name: /^Show the bot’s work/ }).click();
  const step = page.getByRole('listitem').filter({ hasText: 'Auto-approved' });
  await expect(step).toBeVisible();

  const name = step.getByText('Update task', { exact: true });
  expect((await name.boundingBox())?.width ?? 0).toBeGreaterThan(20);
  await expect(step.getByTitle(REASON)).toBeVisible();
  const widest = await step.evaluate((el) => {
    let box: Element | null = el;
    while (box && getComputedStyle(box).overflowY !== 'auto') box = box.parentElement;
    return box ? box.scrollWidth - box.clientWidth : -1;
  });
  expect(widest).toBe(0);

  const limit = page.getByRole('listitem').filter({ hasText: /Gmail limit · until/ });
  const cut = await limit
    .getByText(/Gmail limit · until/)
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(cut).toBe(0);
});
