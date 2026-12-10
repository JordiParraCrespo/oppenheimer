import { expect, test } from '@playwright/test';
import { provisionedUser, signInAs } from '../../support/web';

/**
 * Duplicate from a bot's sidebar row, against the real control plane: the copy
 * lands right after it with a numbered name, opens on its Profile, and carries
 * the original's instructions, skills, tool settings and rules. What each field
 * of the copy holds is the API's handler and integration specs.
 */
test('duplicates a bot from its sidebar row', async ({ page }) => {
  const owner = await provisionedUser('botcopy');
  await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
  const bot = (await (
    await owner.api.post('/api/v1/bots', { data: { name: 'Reviewer', provider: 'glm' } })
  ).json()) as { id: string };
  await owner.api.put(`/api/v1/bots/${bot.id}/documents/instructions`, {
    data: { content: 'Review every pull request.', baseRevision: 1 },
  });
  await owner.api.post(`/api/v1/bots/${bot.id}/skills`, {
    data: { name: 'triage', description: 'Sort the inbox', body: 'Read, label, archive.' },
  });
  const permissions = (await (
    await owner.api.get(`/api/v1/bots/${bot.id}/permissions`)
  ).json()) as { tools: { name: string }[] };
  const tool = permissions.tools[0].name;
  await owner.api.put(`/api/v1/bots/${bot.id}/permissions/tools/${tool}`, {
    data: { decision: 'off' },
  });
  await owner.api.post(`/api/v1/bots/${bot.id}/permissions/rules`, {
    data: { effect: 'ask', text: 'Ask me before merging anything.' },
  });
  await owner.api.post('/api/v1/bots', { data: { name: 'Zeta', provider: 'glm' } });
  await signInAs(page, owner.user);

  await page.goto(`/bots/${bot.id}`);
  const row = page.locator('[data-slot="bot-row"]').filter({ hasText: 'Reviewer' });
  await row.hover();
  await row.getByRole('button', { name: 'Bot options' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();

  await expect(page).toHaveURL(/\/bots\/[0-9a-f-]+\/settings\/profile$/);
  await expect(page.getByText('Duplicated as “Reviewer 2”.')).toBeVisible();
  const copyId = /\/bots\/([0-9a-f-]+)\//.exec(page.url())?.[1];
  expect(copyId).toBeDefined();
  expect(copyId).not.toBe(bot.id);
  // Right after the original, before the bot that followed it.
  await expect(page.locator('[data-slot="bot-row"]')).toHaveText([
    /Reviewer$/,
    /Reviewer 2/,
    /Zeta/,
  ]);

  const documents = (await (await owner.api.get(`/api/v1/bots/${copyId}/documents`)).json()) as {
    name: string;
    content: string;
    revision: number;
  }[];
  expect(documents).toContainEqual(
    expect.objectContaining({
      name: 'instructions',
      content: 'Review every pull request.',
      revision: 1,
    }),
  );
  const skills = (await (await owner.api.get(`/api/v1/bots/${copyId}/skills`)).json()) as {
    name: string;
  }[];
  expect(skills.map((skill) => skill.name)).toEqual(['triage']);
  // It asks where the original asks: the tool turned off and the rule come with it.
  const copied = (await (await owner.api.get(`/api/v1/bots/${copyId}/permissions`)).json()) as {
    tools: { name: string; decision: string }[];
    rules: { effect: string; text: string }[];
  };
  expect(copied.tools.find((row) => row.name === tool)?.decision).toBe('off');
  expect(copied.rules).toEqual([
    expect.objectContaining({ effect: 'ask', text: 'Ask me before merging anything.' }),
  ]);
});
