import { expect, test } from '@playwright/test';
import { insertBotMailRoutine, insertBotRoutine, routinePausedAt } from '../../support/db';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * A bot's Routines tab in a browser, against the real control plane. The chat
 * is where a routine is made, through the bot's own tool and a real model, so
 * the routine is seeded; what is under test is the tab: the card reads the
 * routine, the switch pauses and resumes it on the server, Edit changes its
 * name and prompt on the server (and hands when it runs to the chat, the
 * routine named), and Delete takes it away. What breaks this: an Edit that
 * saves nothing, or saves and leaves the card showing the old routine.
 */

test("a bot's routine on its Routines tab, from the card to Delete", async ({ page }) => {
  const owner = await provisionedUser('botroutines');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  await signInAs(page, owner.user);

  // With none, the tab says what a routine is and sends you to the chat.
  await page.goto(`/bots/${bot.id}/settings/routines`);
  await expect(page.getByText(/Ask it in chat to set one up/)).toBeVisible();

  const routineId = await insertBotRoutine(
    bot.id,
    'Morning PR digest',
    'List the open pull requests.',
  );
  await page.reload();
  const card = page.locator('[data-slot="routine-card"]').filter({ hasText: 'Morning PR digest' });
  await expect(card).toContainText('Schedule · Daily at 09:00');
  await expect(card).toContainText('List the open pull requests.');

  // The switch pauses it on the server, and turns it back on.
  await card.getByRole('switch', { name: 'Run “Morning PR digest” on its own' }).click();
  await expect(card).toHaveAttribute('data-paused', 'true');
  await expect.poll(() => routinePausedAt(routineId)).not.toBeNull();
  await card.getByRole('switch', { name: 'Run “Morning PR digest” on its own' }).click();
  await expect(card).not.toHaveAttribute('data-paused', 'true');
  await expect.poll(() => routinePausedAt(routineId)).toBeNull();

  // Edit changes the name and prompt by hand, on the server and on the card.
  await card.getByRole('button', { name: 'Edit routine' }).click();
  let edit = page.getByRole('dialog', { name: 'Edit “Morning PR digest”' });
  await expect(edit).toContainText('Schedule · Daily at 09:00');
  await edit.getByLabel('Name').fill('Evening PR digest');
  await edit.getByLabel('Prompt').fill('List the pull requests merged today.');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  const edited = page
    .locator('[data-slot="routine-card"]')
    .filter({ hasText: 'Evening PR digest' });
  await expect(edited).toContainText('List the pull requests merged today.');
  const {
    data: [stored],
  } = (await (await owner.api.get(`/api/v1/bots/${bot.id}/routines`)).json()) as {
    data: { name: string; prompt: string }[];
  };
  expect(stored).toMatchObject({
    name: 'Evening PR digest',
    prompt: 'List the pull requests merged today.',
  });

  // When it runs is the chat's: Ask in chat names the routine in the composer.
  await edited.getByRole('button', { name: 'Edit routine' }).click();
  edit = page.getByRole('dialog', { name: 'Edit “Evening PR digest”' });
  await edit.getByRole('button', { name: 'Ask in chat' }).click();
  await expect(page).toHaveURL(new RegExp(`/bots/${bot.id}$`));
  await expect(page.getByRole('textbox', { name: 'Message Juno' })).toHaveValue(
    'Change when “Evening PR digest” runs: ',
  );

  // Delete asks first, then the tab is empty again.
  await page.goto(`/bots/${bot.id}/settings/routines`);
  await edited.getByRole('button', { name: 'Delete routine' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete “Evening PR digest”?' });
  await confirm.getByRole('button', { name: 'Delete routine' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText(/Ask it in chat to set one up/)).toBeVisible();
});

/**
 * The same tasks in the panel beside the chat, changed where they are listed.
 * What breaks this: a button that does nothing on the server, words typed in
 * the composer written over by a new task, or a focus left nowhere once the
 * row, or the panel over a narrow window's chat, is gone.
 */
test('a scheduled task paused, edited and deleted in the panel, and a new one asked for', async ({
  page,
}) => {
  const owner = await provisionedUser('botpaneltasks');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  const taskId = await insertBotRoutine(bot.id, 'Morning brief', 'Go through the plan.');
  await insertBotRoutine(bot.id, 'Weekly sweep', 'Read the advisories.');
  await signInAs(page, owner.user);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/bots/${bot.id}`);

  const panel = page.getByRole('complementary', { name: 'Activity' });
  const composer = page.getByRole('textbox', { name: 'Message Juno' });
  const brief = panel.getByRole('button', { name: /^Morning brief/ });
  await expect(panel.getByText('2 scheduled tasks')).toBeVisible();
  await brief.click();
  await panel.getByRole('button', { name: 'Pause' }).click();
  await expect(brief).toContainText('Paused · Daily at 09:00');
  await expect.poll(() => routinePausedAt(taskId)).not.toBeNull();
  await panel.getByRole('button', { name: 'Resume' }).click();
  await expect.poll(() => routinePausedAt(taskId)).toBeNull();
  await panel.getByRole('button', { name: 'Run now' }).click();
  await expect(panel.getByText('Recent runs')).toBeVisible();

  await panel.getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit “Morning brief”' });
  await edit.getByLabel('Name').fill('Evening brief');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(panel.getByRole('button', { name: /^Evening brief/ })).toBeVisible();

  // When it runs is the chat's to change: the words go under what was typed, which keeps the focus.
  await composer.fill('Half a thought');
  await panel.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ask in chat' }).click();
  await expect(composer).toHaveValue('Half a thought\nChange when “Evening brief” runs: ');
  await expect(composer).toBeFocused();

  await panel.getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete “Evening brief”?' });
  await confirm.getByRole('button', { name: 'Delete task' }).click();
  await expect(panel.getByText('1 scheduled task')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'New scheduled task' })).toBeFocused();

  // Over a narrow window's chat, the panel makes way for the message it starts.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.locator('[data-slot="chat-face"]').click();
  await panel.getByRole('button', { name: 'New scheduled task' }).click();
  await expect(panel).toBeHidden();
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue(/Set up a scheduled task: $/);
  await owner.api.dispose();
});

/**
 * What became of a routine reaches its bot's history whatever changed it,
 * without a line in the chat for a change the owner made, and the
 * workspace's routines are on the automations overview's Bot routines tab.
 * What breaks this: a change on the tab that the bot
 * never hears of or hears of twice, a line for it in the middle of the chat,
 * or a routine the Bot routines tab does not list.
 */
test("a routine's change in its bot's chat, and the routine on the Bot routines tab", async ({
  page,
}) => {
  const owner = await provisionedUser('botroutineline');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  const routineId = await insertBotRoutine(bot.id, 'Morning PR digest', 'List the open PRs.');
  await signInAs(page, owner.user);

  // Paused from the tab while the chat is open: the bot's history has it once, the chat no line.
  await page.goto(`/bots/${bot.id}`);
  const paused = await owner.api.patch(`/api/v1/bots/${bot.id}/routines/${routineId}`, {
    data: { enabled: false },
  });
  expect(paused.ok()).toBeTruthy();
  await expect
    .poll(async () => {
      const conversation = (await (
        await owner.api.get(`/api/v1/bots/${bot.id}/conversation`)
      ).json()) as { messages?: { event?: { kind: string; activity?: string } | null }[] };
      return (conversation.messages ?? []).filter(
        (message) => message.event?.kind === 'routine' && message.event.activity === 'paused',
      ).length;
    })
    .toBe(1);
  await page.reload();
  await expect(page.getByText('Ask Juno anything.')).toBeVisible();
  // The activity panel beside the chat names the routine, and once it does nothing else may.
  const panel = page.getByRole('complementary', { name: 'Activity' });
  await expect(panel.getByText('Morning PR digest')).toBeVisible();
  await expect(page.getByText(/Morning PR digest/)).toHaveCount(1);

  // The overview's Bot routines tab lists it under its bot, and the row opens
  // the bot's Routines tab.
  await page.goto('/automations');
  await page.getByRole('link', { name: 'Bot routines', exact: true }).click();
  await expect(page).toHaveURL(/\/automations\/routines$/);
  const row = page.getByRole('row', { name: 'Morning PR digest' });
  await expect(row).toContainText('Runs on Juno');
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/bots/${bot.id}/settings/routines$`));
});

/**
 * A routine that wakes on new mail reads as mail on its card: its glyph and
 * "Gmail · …" line, with the search it waits for or "Any new mail". What breaks
 * this: a mail trigger the console does not know, drawn as a schedule or
 * dropped from the card.
 */
test('a routine that wakes on new mail says so on its card', async ({ page }) => {
  const owner = await provisionedUser('botmailroutine');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Juno', provider: 'glm' } })
  ).json()) as { id: string };
  const account = '33333333-3333-4333-8333-333333333333';
  await insertBotMailRoutine(bot.id, 'Answer billing', account, 'from:billing@client.test');
  await insertBotMailRoutine(bot.id, 'Triage the inbox', account, null);
  await signInAs(page, owner.user);

  await page.goto(`/bots/${bot.id}/settings/routines`);
  const cards = page.locator('[data-slot="routine-card"]');
  await expect(cards.filter({ hasText: 'Answer billing' })).toContainText(
    'Gmail · New mail matching “from:billing@client.test”',
  );
  await expect(cards.filter({ hasText: 'Triage the inbox' })).toContainText('Gmail · Any new mail');
  await owner.api.dispose();
});
