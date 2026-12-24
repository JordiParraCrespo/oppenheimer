import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { attach, pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession } from '../../support/sessions';
import { signInAs } from '../../support/web';

/**
 * A Grok session's conversation on a real runner, read as the chat. The
 * updates are ones Grok 1.0.116 wrote (the runner's own saved example), put
 * where the host's Grok keeps them, under the session's own id. Regression:
 * the chat drew Grok's own tool names and raw JSON in place of the commands
 * and the edits. Needs the console on `WEB_URL`.
 */
test.describe.configure({ timeout: 180_000 });
test.use({ baseURL: WEB_URL });

const UPDATES = new URL(
  '../../../apps/runner/internal/sessions/adapters/agents/grok/testdata/conversation.jsonl',
  import.meta.url,
);

test('a Grok session reads as the chat, with its commands and edits', async ({ page, request }) => {
  const up = await request.get(WEB_URL).then(
    (response) => response.ok(),
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetgrokchat');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'grok-chat');
  const sessionId = await createSession(api, box.id, installationId, { agent: 'grok' });

  const terminal = await attach(api, sessionId);
  await terminal.waitFor(`--session-id ${sessionId}`, 120_000);
  await terminal.close();
  const updates = readFileSync(UPDATES).toString('base64');
  box.host.exec(
    `chat=\${GROK_HOME:-~/.grok}/sessions/saved/${sessionId} && mkdir -p $chat && echo ${updates} | base64 -d > $chat/updates.jsonl`,
  );

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();

  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('wait for it'),
  ).toBeVisible({ timeout: 30_000 });
  for (const turn of await page.getByRole('button', { name: /Worked for/ }).all()) {
    await turn.click();
  }
  await expect(page.getByText('cat wallet.js && exit 3').first()).toBeVisible();
  await expect(page.getByText('sleep 60')).toBeVisible();
  await expect(page.getByText('run_terminal_command', { exact: true })).toHaveCount(0);
  await expect(page.getByText('search_replace', { exact: true })).toHaveCount(0);
});
