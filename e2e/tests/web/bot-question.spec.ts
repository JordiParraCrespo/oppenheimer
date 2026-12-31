import { expect, test } from '@playwright/test';
import { query } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A bot's card of questions in its chat, seeded as `ask_user` stores it (no
 * bot runs a turn here). What is picked and written is there after leaving for
 * another page and after a reload, on the question the person was on; it is
 * sent whole, and the chat keeps the record.
 */
test('answers half-given on a bot’s questions are there on coming back, and are sent', async ({
  page,
}) => {
  const { api, user, userId } = await provisionedUser('bot-question');
  const bot = (await (
    await api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  const [{ organizationId }] = await query<{ organizationId: string }>(
    'SELECT "organizationId" FROM bot WHERE id = $1',
    [bot.id],
  );
  await query(
    `INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
     VALUES ($2, $1, $2, 'console') ON CONFLICT (id) DO NOTHING`,
    [organizationId, bot.id],
  );
  const [{ id: turnId }] = await query<{ id: string }>(
    `INSERT INTO bot_turn ("organizationId","botId","conversationId","requestedByUserId",provider,model,status,"startedAt","endedAt")
     VALUES ($1,$2,$2,$3,'glm','glm-5.3','completed',now(),now()) RETURNING id`,
    [organizationId, bot.id, userId],
  );
  const asks = (question: string, labels: string[], description: string | null = null) => ({
    header: null,
    question,
    multiSelect: false,
    options: labels.map((label) => ({ label, description })),
  });
  const questions = [
    asks('Which repository should I release?', ['acme/web', 'acme/api']),
    // Taller than a phone: the card has to scroll inside to stay clear of the bot's face.
    asks(
      'Which branch should it come from?',
      ['main (Recommended)', 'next', 'release/10', 'release/11'],
      'What is on it was tested on staging this week, its migrations included. '.repeat(2).trim(),
    ),
  ];
  const [{ id: cardId }] = await query<{ id: string }>(
    `INSERT INTO bot_question ("organizationId","botId","turnId",questions,summary)
     VALUES ($1,$2,$3,$4,'Which repository should I release?') RETURNING id`,
    [organizationId, bot.id, turnId, JSON.stringify(questions)],
  );

  await signInAs(page, user);
  await page.goto(`/bots/${bot.id}`);
  await page.getByRole('button', { name: 'acme/api' }).click();
  const branch = page.getByText('Which branch should it come from?');
  await expect(branch).toBeVisible();
  const own = page.getByRole('textbox', { name: 'Your answer' });
  await own.fill('release/12');

  await page.goto('/sessions');
  await page.goto(`/bots/${bot.id}`);
  await expect(branch).toBeVisible();
  await expect(own).toHaveValue('release/12');
  await page.reload();
  await expect(own).toHaveValue('release/12');
  await page.getByRole('button', { name: 'Previous question' }).click();
  await expect(page.getByRole('button', { name: 'acme/api' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Next question' }).click();

  // On a short window the card scrolls inside: its buttons stay in reach.
  const send = page.getByRole('button', { name: 'Send answers' });
  await page.setViewportSize({ width: 390, height: 480 });
  await expect(send).toBeInViewport({ ratio: 1 });
  // The card stands whole under the bot's face, on a phone (over the tab bar) and beside the list.
  const face = page.locator('[data-slot="chat-floating-head"]');
  const card = page.locator('[data-slot="question-panel"]');
  for (const size of [
    { width: 390, height: 844 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    await expect(send).toBeInViewport({ ratio: 1 });
    await expect(face).toBeVisible();
    const over = await face.boundingBox();
    const under = await card.boundingBox();
    expect(under?.y).toBeGreaterThanOrEqual((over?.y ?? 0) + (over?.height ?? 0));
  }
  await send.click();
  await expect(own).toBeHidden();
  await expect(page.getByText('release/12')).toBeVisible();
  const [stored] = await query<{ status: string; answers: unknown }>(
    'SELECT status, answers FROM bot_question WHERE id = $1',
    [cardId],
  );
  expect(stored).toEqual({
    status: 'answered',
    answers: [
      { picks: [1], other: null },
      { picks: [], other: 'release/12' },
    ],
  });
});
