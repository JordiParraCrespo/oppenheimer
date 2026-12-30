import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { attach, pairedHosts } from '../../support/fleet';
import { connectInstallation, createSession } from '../../support/sessions';
import { signInAs } from '../../support/web';

/**
 * A Codex session's conversation on a real runner, read as the chat. The
 * rollout is one Codex 0.180 wrote with a model that runs its tools from a
 * script (the runner's own saved example), put where the host's Codex keeps
 * them, in the session's directory. Regression: the chat drew the script's
 * JavaScript in place of the commands and the edit it ran. Needs the console
 * on `WEB_URL`.
 */
test.describe.configure({ timeout: 180_000 });
test.use({ baseURL: WEB_URL });

const ROLLOUT = new URL(
  '../../../apps/runner/internal/sessions/adapters/agents/codex/testdata/code-mode.jsonl',
  import.meta.url,
);

test('a Codex session reads as the chat, with the commands its scripts ran', async ({
  page,
  request,
}) => {
  const up = await request.get(WEB_URL).then(
    (response) => response.ok(),
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetcodexchat');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'codex-chat');
  const sessionId = await createSession(api, box.id, installationId, { agent: 'codex' });

  // Codex files a conversation by its directory, which only the pane knows.
  const terminal = await attach(api, sessionId);
  await terminal.waitFor('CODEX-SHIM argv=', 120_000);
  terminal.send('pwd > ~/codex-cwd; echo as""ked\r');
  await terminal.waitFor('asked', 30_000);
  await terminal.close();
  const rollout = Buffer.from(readFileSync(ROLLOUT)).toString('base64');
  box.host.exec(
    `day=\${CODEX_HOME:-~/.codex}/sessions/$(date +%Y/%m/%d) && mkdir -p $day && echo ${rollout} | base64 -d | sed "s#/home/dev/src/app#$(cat ~/codex-cwd)#g" > $day/rollout-saved.jsonl`,
  );

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();

  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('two commands'),
  ).toBeVisible({ timeout: 30_000 });
  for (const turn of await page.getByRole('button', { name: /Worked for/ }).all()) {
    await turn.click();
  }
  await expect(page.getByText('cat wallet.js && exit 3')).toBeVisible();
  await expect(page.getByText('git status --short')).toBeVisible();
  await expect(page.getByText('tools.exec_command')).toHaveCount(0);
  await expect(page.getByText('tools.apply_patch')).toHaveCount(0);
});
