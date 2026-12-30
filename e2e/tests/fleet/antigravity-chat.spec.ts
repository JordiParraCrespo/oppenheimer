import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { attach, pairedHosts } from '../../support/fleet';
import { expectComposerClickable } from '../../support/session-chat';
import { connectInstallation, createSession } from '../../support/sessions';
import { signInAs } from '../../support/web';

/**
 * An Antigravity (`agy`) session on a real runner, from its launch to the Chat
 * tab and back from a restart. The runner finds the conversation agy keeps
 * under `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl`
 * via `~/.gemini/antigravity-cli/cache/last_conversations.json`, the console
 * draws its steps as the chat, then each step appended after it opened, the
 * composer sends to it as a paste, and a restart resumes it with `--continue`. Needs the console on `WEB_URL`.
 */
test.describe.configure({ timeout: 180_000 });
test.use({
  baseURL: WEB_URL,
});

/** Appends step records to the host's Antigravity conversation, as agy 1.5.20 would. */
function appendAntigravity(
  host: { exec: (commandLine: string) => string },
  records: object[],
): void {
  const script = `
import json, os, sys, time
home = os.path.join(os.path.expanduser("~"), ".gemini", "antigravity-cli")
with open(os.path.join(home, "cache", "last_conversations.json")) as f:
    mapping = json.load(f)
conv_id = list(mapping.values())[-1]
path = os.path.join(home, "brain", conv_id, ".system_generated", "logs", "transcript_full.jsonl")
with open(path) as f:
    next_idx = sum(1 for _ in f)
with open(path, "a") as out:
    for record in json.loads(sys.argv[1]):
        record.setdefault("step_index", next_idx)
        next_idx += 1
        record.setdefault("status", "DONE")
        record.setdefault("created_at", time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
        out.write(json.dumps(record) + "\\n")
`;
  const encoded = Buffer.from(script).toString('base64');
  const payload = Buffer.from(JSON.stringify(records)).toString('base64');
  host.exec(`python3 -c "$(echo ${encoded} | base64 -d)" "$(echo ${payload} | base64 -d)"`);
}

test('an Antigravity session starts agy with its task, reads as the chat, live, takes the composer’s message, and restarts with --continue', async ({
  page,
  request,
}) => {
  const up = await request.get(WEB_URL).then(
    (response) => response.ok(),
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetagy');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'agy');
  const sessionId = await createSession(api, box.id, installationId, {
    agent: 'antigravity',
    launch: { model: 'gemini-4-neon', permission: 'ask' },
    prompt: 'Fix the failing wallet test',
  });

  const terminal = await attach(api, sessionId);
  await terminal.waitFor(
    'AGY-SHIM argv=--model gemini-4-neon --mode default --prompt-interactive Fix the failing wallet test',
    120_000,
  );
  await terminal.close();

  // The folder agy ran in was trusted before it started; without it a real
  // agy stops on "Do you trust the contents of this project?".
  const folders = JSON.parse(
    box.host.exec(`python3 -c 'import json, os
home = os.path.join(os.path.expanduser("~"), ".gemini", "antigravity-cli")
ran_in = list(json.load(open(os.path.join(home, "cache", "last_conversations.json"))))
trusted = json.load(open(os.path.join(home, "settings.json")))["trustedWorkspaces"]
print(json.dumps({"ranIn": ran_in, "trusted": trusted}))'`),
  ) as { ranIn: string[]; trusted: string[] };
  expect(folders.ranIn).toHaveLength(1);
  expect(folders.trusted).toContain(folders.ranIn[0]);

  appendAntigravity(box.host, [
    { source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: 'hidden internal note' },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon-high',
      input_tokens: 2400,
      cache_read_tokens: 8000,
      output_tokens: 120,
      thinking: 'Run the wallet test first.',
      tool_calls: [
        {
          name: 'run_command',
          args: { CommandLine: 'pnpm test wallet', toolSummary: 'Run wallet tests' },
        },
      ],
    },
    {
      source: 'MODEL',
      type: 'GENERIC',
      content:
        'Created At: 2026-11-30T20:00:01+01:00\nCompleted At: 2026-11-30T20:00:02+01:00\n1 failed',
    },
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon-high',
      content: 'Found it: `reduce` had no initial value.',
    },
  ]);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();

  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('Fix the failing wallet test'),
  ).toBeVisible();
  await expect(page.getByText('had no initial value.')).toBeVisible();
  await expect(page.getByText('Gemini 4 Neon', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Worked for/ }).click();
  await expect(page.getByText('pnpm test wallet')).toBeVisible();

  appendAntigravity(box.host, [
    {
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      model: 'gemini-4-neon-high',
      content: 'Fixed and verified.',
    },
  ]);
  await expect(page.getByText('Fixed and verified.')).toBeVisible({ timeout: 15_000 });

  // A message from the composer reaches agy as a paste, one line too: agy
  // takes an Enter within 10 ms of typed keys for a newline in a paste, and
  // the relay can hand the words and the Enter over together.
  const prompt = await attach(api, sessionId);
  const composer = await expectComposerClickable(page, 'Antigravity');
  await composer.fill('Run the tests');
  await page.keyboard.press('Enter');
  await prompt.waitFor('AGY-GOT <paste>Run the tests</paste>', 30_000);
  // And so does a follow-up the API types (`opp`, MCP, a bot).
  const followUp = await api.post(`/api/v1/sessions/${sessionId}/prompt`, {
    data: { text: 'Now the docs' },
  });
  expect(followUp.status(), await followUp.text()).toBeLessThan(300);
  await prompt.waitFor('AGY-GOT <paste>Now the docs</paste>', 30_000);

  // agy takes no Enter on a prompt with no text, an attached image included:
  // an image alone is kept in the composer, with the reason, and nothing
  // reaches agy until words go with it, in the same message as its path.
  await page.locator('input[type="file"]').setInputFiles({
    name: 'shot.png',
    mimeType: 'image/png',
    buffer: await page.getByText('Fixed and verified.').screenshot(),
  });
  await composer.click();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText(
    'Antigravity sends a file only with a message.',
  );
  await composer.fill('What is wrong here?');
  await page.keyboard.press('Enter');
  const screen = await prompt.waitFor('<paste>What is wrong here?</paste>', 30_000);
  const sent = screen.split('\n').filter((line) => line.includes('.png</paste>'));
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('</paste><paste>What is wrong here?</paste>');
  await prompt.close();

  expect((await api.post(`/api/v1/sessions/${sessionId}/stop`)).status()).toBeLessThan(300);
  const stoppedAt = async () =>
    (
      (await (await api.get(`/api/v1/sessions/${sessionId}`)).json()) as {
        stoppedAt: string | null;
      }
    ).stoppedAt;
  await expect.poll(stoppedAt, { timeout: 30_000 }).not.toBeNull();
  expect((await api.post(`/api/v1/sessions/${sessionId}/restart`)).status()).toBeLessThan(300);
  await expect.poll(stoppedAt, { timeout: 60_000 }).toBeNull();
  const restarted = await attach(api, sessionId);
  await restarted.waitFor('AGY-SHIM argv=--model gemini-4-neon --mode default --continue', 120_000);
  await restarted.close();
});
