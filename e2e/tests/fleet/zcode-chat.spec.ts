import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { attach, pairedHosts } from '../../support/fleet';
import { expectComposerClickable } from '../../support/session-chat';
import { connectInstallation, createSession } from '../../support/sessions';
import { signInAs } from '../../support/web';

/**
 * A ZCode session on a real runner, from its launch to the Chat tab: ZCode
 * takes no first task, so the composer types it, after emptying a prompt that
 * holds text nobody typed; the runner reads the conversation out of ZCode's
 * SQLite database, and the console draws it, then each message ZCode writes
 * after. Needs the console on `WEB_URL`.
 */
test.describe.configure({ timeout: 180_000 });
test.use({ baseURL: WEB_URL });

/** Adds messages to the newest conversation in the host's ZCode database, each with its parts. */
function appendZCode(
  host: { exec: (commandLine: string) => string },
  messages: { data: object; parts: object[] }[],
): void {
  const script = `
import json, os, sqlite3, sys, time, uuid
db = sqlite3.connect(os.path.join(os.path.expanduser("~"), ".zcode/cli/db/db.sqlite"), timeout=10)
session = db.execute("SELECT id FROM session ORDER BY time_updated DESC LIMIT 1").fetchone()[0]
now = int(time.time() * 1000)
for message in json.loads(sys.argv[1]):
    now += 1
    name = "msg_%d_%s" % (now, uuid.uuid4().hex[:6])
    message["data"]["time"] = {"created": now, "completed": now}
    db.execute("INSERT INTO message VALUES (?, ?, ?, ?, ?, NULL)", (name, session, now, now, json.dumps(message["data"])))
    for n, part in enumerate(message["parts"]):
        db.execute("INSERT INTO part VALUES (?, ?, ?, ?, ?, ?, ?)", (name + "-p%d" % n, name, session, now, now, json.dumps(part), n))
db.execute("UPDATE session SET time_updated = ? WHERE id = ?", (now, session))
db.commit()
`;
  const encoded = Buffer.from(script).toString('base64');
  const payload = Buffer.from(JSON.stringify(messages)).toString('base64');
  host.exec(`python3 -c "$(echo ${encoded} | base64 -d)" "$(echo ${payload} | base64 -d)"`);
}

test('a ZCode session takes its task from the composer alone, reads as the chat, and goes on live', async ({
  page,
  request,
}) => {
  const up = await request.get(WEB_URL).then(
    (response) => response.ok(),
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetzcode');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'zcode');
  const sessionId = await createSession(api, box.id, installationId, {
    agent: 'zcode',
    launch: { model: 'GLM-5.4', permission: 'ask' },
  });
  const terminal = await attach(api, sessionId);
  await terminal.waitFor('ZCODE-SHIM argv=--mode build', 120_000);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  const composer = await expectComposerClickable(page, 'ZCode');
  await composer.fill('Fix the failing wallet test');
  await page.keyboard.press('Enter');
  await terminal.waitFor('ZCODE-GOT Fix the failing wallet test', 30_000);
  await terminal.close();
  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('Fix the failing wallet test'),
  ).toHaveCount(1);

  appendZCode(box.host, [
    {
      data: { role: 'user', semantics: { uiVisibility: 'hidden' } },
      parts: [{ type: 'text', text: 'hidden reminder', synthetic: true }],
    },
    {
      data: { role: 'assistant', modelId: 'glm-5.4', finish: 'stop' },
      parts: [
        {
          type: 'tool',
          callID: 'call_1',
          tool: 'Bash',
          state: {
            status: 'completed',
            input: { command: 'pnpm test wallet' },
            output: '1 failed',
            time: { start: 1, end: 2 },
          },
        },
        {
          type: 'text',
          text: 'Found it: `reduce` had no initial value.',
          time: { start: 3, end: 4 },
        },
      ],
    },
  ]);
  await expect(page.getByText('had no initial value.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('hidden reminder')).toHaveCount(0);
  await page.getByRole('button', { name: /Worked for/ }).click();
  await expect(page.getByText('pnpm test wallet')).toBeVisible();

  appendZCode(box.host, [
    {
      data: { role: 'assistant', modelId: 'glm-5.4', finish: 'stop' },
      parts: [{ type: 'text', text: 'Fixed and tested.', time: { start: 5, end: 6 } }],
    },
  ]);
  await expect(page.getByText('Fixed and tested.')).toBeVisible({ timeout: 15_000 });
});
