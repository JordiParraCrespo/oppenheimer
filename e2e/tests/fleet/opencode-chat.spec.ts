import { expect, test } from '@playwright/test';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { attach, pairedHosts } from '../../support/fleet';
import { expectComposerClickable } from '../../support/session-chat';
import { connectInstallation, createSession } from '../../support/sessions';
import { signInAs } from '../../support/web';

/**
 * An OpenCode session on a real runner, from its launch to the Chat tab: the
 * runner reads the conversation off the API OpenCode serves with the session's
 * own password, the console draws it as the chat and then what changes in it,
 * a permission on OpenCode's screen is answered with the keys its dialog
 * takes, and Stop presses Escape twice, as OpenCode asks. Needs the console on
 * `WEB_URL`.
 */
test.describe.configure({ timeout: 180_000 });
test.use({ baseURL: WEB_URL });

type Host = { exec: (commandLine: string) => string };

/** Writes a file on the host whole, as a rename, so a reader never sees half of one. */
function put(host: Host, file: string, text: string): void {
  const body = Buffer.from(text).toString('base64');
  host.exec(`echo ${body} | base64 -d > ~/${file}.new && mv ~/${file}.new ~/${file}`);
}

const at = Date.now();
const user = (id: string, text: string) => ({
  info: { id, role: 'user', time: { created: at } },
  parts: [{ id: `${id}-p`, type: 'text', text }],
});
const reply = (id: string, done: boolean, ...parts: object[]) => ({
  info: {
    id,
    role: 'assistant',
    modelID: 'gpt-9',
    time: { created: at, ...(done ? { completed: at + 1000 } : {}) },
    ...(done ? { finish: 'stop' } : {}),
  },
  parts,
});
const text = (id: string, words: string) => ({
  id,
  type: 'text',
  text: words,
  time: { start: at, end: at + 1 },
});
const call = (id: string, tool: string, input: object, output?: string) => ({
  id,
  type: 'tool',
  callID: `call-${id}`,
  tool,
  state:
    output === undefined
      ? { status: 'running', input, time: { start: at } }
      : { status: 'completed', input, output, time: { start: at, end: at + 1 } },
});

/** OpenCode's screen while it asks to run a command, the cursor on "Allow once" told by its colour. */
const asking = (command: string) =>
  [
    '  ┃',
    '  ┃  △ Permission required',
    '  ┃    # Shell command',
    '  ┃',
    `  ┃  $ ${command}`,
    '  ┃',
    '  ┃   \u001b[43m Allow once \u001b[0m  Allow always   Reject     ⇆ select  enter confirm',
    '  ┃',
  ].join('\n');

test('an OpenCode session reads as the chat, live, answers its permission, takes the composer’s message, and is stopped', async ({
  page,
  request,
}) => {
  const up = await request.get(WEB_URL).then(
    (response) => response.ok(),
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user: person } = await signedUpContext('fleetopencode');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'opencode');
  const sessionId = await createSession(api, box.id, installationId, {
    agent: 'opencode',
    prompt: 'Fix the failing wallet test',
  });
  const terminal = await attach(api, sessionId);
  await terminal.waitFor('--prompt Fix the failing wallet test', 120_000);
  const keys = () => box.host.exec('cat ~/opencode-keys 2>/dev/null || true').split('\n');

  await signInAs(page, person);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('Fix the failing wallet test'),
  ).toBeVisible();

  // A command OpenCode asks about: the card answers its dialog with Enter.
  const task = user('msg_000', 'Fix the failing wallet test');
  const run = { command: 'pnpm test wallet', description: 'Run the wallet test' };
  put(
    box.host,
    'opencode.json',
    JSON.stringify({
      busy: true,
      messages: [task, reply('msg_001', false, call('a', 'bash', run))],
    }),
  );
  put(box.host, 'opencode-screen', asking('pnpm test wallet'));
  await page.getByRole('button', { name: 'Allow once' }).click({ timeout: 30_000 });
  await expect.poll(keys, { timeout: 15_000 }).toContain('<enter>');
  box.host.exec('printf "\\033[2J\\033[H  esc interrupt\\n" > ~/opencode-screen');
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeHidden();

  // The patch a GPT model edits with is each file it changed, not a tool's name.
  const patch = {
    patchText:
      '*** Begin Patch\n*** Update File: wallet.ts\n@@\n-sum(a)\n+sum(a, 0)\n*** Add File: empty.ts\n+export {};\n*** End Patch',
  };
  put(
    box.host,
    'opencode.json',
    JSON.stringify({
      busy: false,
      messages: [
        task,
        reply(
          'msg_001',
          true,
          call('a', 'bash', run, '1 failed'),
          call('b', 'apply_patch', patch, 'Done.'),
          text('c', 'Found it: `reduce` had no initial value.'),
        ),
      ],
    }),
  );
  await expect(page.getByText('had no initial value.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('2 files changed')).toBeVisible();
  await page.getByRole('button', { name: /Worked for/ }).click();
  await page.getByRole('button', { name: 'Edited 1 file, wrote 1 file, ran 1 command' }).click();
  await expect(page.getByText('pnpm test wallet')).toBeVisible();
  await expect(page.getByText('apply_patch')).toHaveCount(0);

  const composer = await expectComposerClickable(page, 'OpenCode');
  await composer.fill('Now the docs');
  await page.keyboard.press('Enter');
  await expect.poll(keys, { timeout: 15_000 }).toContain('Now the docs');

  // OpenCode answers the first Escape with "esc again to interrupt", and takes
  // two that arrive together for another key.
  const state = JSON.parse(box.host.exec('cat ~/opencode.json')) as { messages: object[] };
  const more = [...state.messages, user('msg_002', 'Now the docs')];
  put(box.host, 'opencode.json', JSON.stringify({ busy: true, messages: more }));
  await page.getByRole('button', { name: 'Stop' }).click({ timeout: 15_000 });
  await expect
    .poll(() => keys().filter((read) => read === '<esc>').length, { timeout: 15_000 })
    .toBe(2);
  await terminal.close();
});
