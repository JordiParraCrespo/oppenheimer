import { expect, test } from '@playwright/test';
import { insertBotActivity } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

const REASON =
  'Auto-approved: This read-only lookup checks a branch’s commit SHA in your designated working repository without launching a session or changing anything.';

/**
 * A step that ran without its card says why on its line ("Auto-approved: …"),
 * and that reason is a sentence. What breaks this: the reason set not to
 * shrink, so the sentence pushed the chat wider than its pane (a sideways
 * scrollbar under the transcript) and squeezed the step's own name to nothing;
 * or a cap on it that cuts a short one (a rate limit's time) the line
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
      outcome: null,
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

// What breaks this: a command's outcome lost between the API and the chat, so
// one the host refused reads "Ran"; a failed subagent with no way to why.
test('says what became of a command and a subagent that failed, and opens a search to its links', async ({
  page,
}) => {
  const owner = await provisionedUser('bottraceoutcome');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Jango', provider: 'glm' } })
  ).json()) as { id: string };
  const step = {
    isError: false,
    rateLimit: null,
    outcome: null,
    sessionId: null,
    subagents: null,
    mailDraft: null,
    allowedBy: null,
  };
  const argv = ['pnpm', 'test', 'a-very-long-filter-'.repeat(20)];
  await insertBotActivity(bot.id, [
    {
      ...step,
      callId: 'a',
      name: 'run_command',
      input: { argv },
      output: 'build-02 refused it.',
      outcome: { kind: 'failed', reason: 'build-02 refused: not on its allowlist' },
    },
    {
      ...step,
      callId: 'b',
      name: 'run_command',
      input: { argv: ['git', 'push'] },
      output: 'It is on a card.',
      outcome: { kind: 'asked', reason: null },
    },
  ]);
  await insertBotActivity(bot.id, [
    {
      ...step,
      callId: 'c',
      name: 'delegate',
      input: { tasks: [{ task: 'Check the pull request' }] },
      output: '1 subagent ran',
      subagents: [
        {
          task: 'Check the pull request',
          status: 'timed_out',
          result: 'Stopped after 90 seconds, its limit.',
          toolCalls: ['sessions_read'],
          inputTokens: 900,
          outputTokens: 100,
          durationMs: 90_000,
        },
      ],
    },
  ]);
  await insertBotActivity(bot.id, [
    {
      ...step,
      callId: 'd',
      name: 'WebSearch',
      input: { query: 'bun' },
      output: `Links: ${JSON.stringify([{ title: 'Bun docs', url: 'https://bun.sh/docs' }])}`,
    },
  ]);

  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  await page.getByRole('button', { name: /^Show the bot’s work/ }).click();

  const refused = page.getByRole('listitem').filter({ hasText: 'a-very-long-filter-' });
  await expect(refused.getByText('failed', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(refused.getByText('build-02 refused: not on its allowlist')).toBeVisible();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Asked to run git push' }),
  ).toBeVisible();

  await page.getByRole('button', { name: /^Ran 1 subagent/ }).click();
  await expect(page.getByText('Stopped after 90 seconds, its limit.')).toBeVisible();
  await page.getByRole('button', { name: /Check the pull request/ }).click();
  await expect(page.getByText('90s · 1K tokens')).toBeVisible();
  await expect(page.getByText('Read session', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /Searched the web for “bun”/ }).click();
  await expect(page.getByRole('link', { name: /Bun docs/ })).toHaveAttribute(
    'href',
    'https://bun.sh/docs',
  );
});

// What breaks this: a line that does not give way to its Open session, so a
// long task pushes the button out of the chat and the chat scrolls sideways.
test('keeps Open session inside the chat beside a long task and a long reason', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const owner = await provisionedUser('bottraceopen');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Jango', provider: 'glm' } })
  ).json()) as { id: string };
  await insertBotActivity(bot.id, [
    {
      callId: 'a',
      name: 'sessions_start',
      input: { prompt: 'Fix the login redirect that drops the session cookie, and add a test' },
      output: 'Started.',
      isError: false,
      rateLimit: null,
      outcome: null,
      sessionId: '0b6c3f0e-5a7d-4c1e-9f2a-1d2e3f4a5b6c',
      subagents: null,
      mailDraft: null,
      allowedBy: REASON,
    },
  ]);
  await insertBotActivity(bot.id, [
    {
      callId: 'b',
      name: 'update_task',
      input: {},
      output: 'ok',
      isError: false,
      rateLimit: null,
      outcome: null,
      sessionId: null,
      subagents: null,
      mailDraft: null,
      allowedBy: 'By you',
    },
  ]);
  await insertBotActivity(bot.id, [
    {
      callId: 'c',
      name: 'run_command',
      input: { argv: ['pnpm', 'test', 'a-very-long-filter-'.repeat(20)] },
      output: 'ok',
      isError: false,
      rateLimit: null,
      outcome: null,
      sessionId: null,
      subagents: null,
      mailDraft: null,
      allowedBy: 'By Ana',
    },
  ]);

  await signInAs(page, owner.user);
  await page.goto(`/bots/${bot.id}`);
  await page.getByRole('button', { name: /^Show the bot’s work/ }).click();
  const step = page.getByRole('listitem').filter({ hasText: 'Start session' });
  await expect(step.getByRole('link', { name: /Open session/ })).toBeInViewport({ ratio: 1 });
  const words = await step
    .getByText(/^Start session/)
    .first()
    .boundingBox();
  expect(words?.width ?? 0).toBeGreaterThan(20);
  const wider = await step.evaluate((el) => {
    let box: Element | null = el;
    while (box && getComputedStyle(box).overflowY !== 'auto') box = box.parentElement;
    return box ? box.scrollWidth - box.clientWidth : -1;
  });
  expect(wider).toBe(0);

  // A short note is as wide as it reads: a gap after it would push its clock away.
  const short = await page.getByTitle('By you', { exact: true }).boundingBox();
  expect(short?.width ?? 0).toBeGreaterThan(20);
  expect(short?.width ?? 0).toBeLessThan(60);
  // Beside a command longer than the line, the command gives way and the note stays whole.
  const besideLong = page.getByTitle('By Ana', { exact: true });
  await expect(besideLong).toBeInViewport({ ratio: 1 });
  expect((await besideLong.boundingBox())?.width ?? 0).toBeGreaterThan(20);
});
