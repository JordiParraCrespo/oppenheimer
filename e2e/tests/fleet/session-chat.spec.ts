import { expect, type Page, test } from '@playwright/test';
import { chromiumPath } from '../../../scripts/lib/chromium.mjs';
import { WEB_URL } from '../../playwright.config';
import { signedUpContext } from '../../support/auth';
import { turnOnForEveryone } from '../../support/flags';
import { pairedHosts } from '../../support/fleet';
import { STUB_TRANSCRIPT, tidied } from '../../support/namer-stub';
import {
  appendTranscript,
  transcriptEntry as entry,
  expectChatFollows,
  expectChatOnTop,
  expectComposerClickable,
  longTurns,
} from '../../support/session-chat';
import { connectInstallation, createSession, waitForLifecycle } from '../../support/sessions';
import { linkLive, showTerminal, signInAs } from '../../support/web';

/**
 * A Claude Code session read as a chat, on a real runner: the host
 * follows the conversation's transcript where Claude Code keeps it, the relay
 * hands its entries to the attached browser, and the console draws them as
 * turns — the history first, then each line the CLI appends. What the chat's
 * composer sends is typed into the same PTY as the grid. The fleet's `claude`
 * is a shim, so the transcript is written here, line by line as the CLI
 * writes it. The composer takes dictation too: Chromium's fake microphone
 * records and the stack's speech stub hears its one sentence. Needs the
 * console on `WEB_URL`.
 */
test.describe.configure({ timeout: 180_000 });
test.use({
  baseURL: WEB_URL,
  launchOptions: {
    executablePath: chromiumPath(),
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
  permissions: ['microphone'],
});

async function screenText(page: Page): Promise<string> {
  return (await page.locator('.xterm-rows').textContent()) ?? '';
}

test('the console reads a Claude Code session as a chat, live, and types into its terminal', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchat');
  await turnOnForEveryone(api, 'session_chat_view');
  await turnOnForEveryone(api, 'voice_dictation');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chat');
  const sessionId = await createSession(api, box.id, installationId);
  const append = (lines: string[]) => appendTranscript(box.host, sessionId, lines);
  append([
    entry('user', 'u1', 'Fix the empty wallet'),
    entry('assistant', 'a1', [
      { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test wallet' } },
    ]),
    entry('user', 'r1', [
      { type: 'tool_result', tool_use_id: 't1', content: '1 failed', is_error: true },
    ]),
    entry('assistant', 'a2', [{ type: 'text', text: 'Found it: `reduce` had no initial value.' }]),
  ]);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  // A session opens on its chat, with nothing to press.
  await expect(toggle.getByRole('button', { name: 'Chat' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('Fix the empty wallet'),
  ).toBeVisible();
  await expect(page.getByText('had no initial value.')).toBeVisible();
  // A settled turn folds its calls behind how long it worked; opened, the
  // agent's command is there.
  await expect(page.getByText('pnpm test wallet')).toBeHidden();
  await page.getByRole('button', { name: /^Worked for/ }).click();
  await expect(page.getByText('pnpm test wallet')).toBeVisible();

  // A line the agent writes after the page opened arrives on its own.
  append([entry('assistant', 'a3', [{ type: 'text', text: 'Fixed and tested.' }])]);
  await expect(page.getByText('Fixed and tested.')).toBeVisible({ timeout: 15_000 });

  // Nothing of the grid under it reaches over the chat, and it scrolls as a chat does.
  await expectChatOnTop(page);
  await expectChatFollows(page, append);

  // Dictation lands in the composer, at the end of the draft, unsent.
  const composer = await expectComposerClickable(page);

  await composer.fill('First,');
  await page.getByRole('button', { name: 'Dictate' }).click();
  const recorder = page.locator('[data-slot="voice-recorder-bar"][data-state="recording"]');
  await expect(recorder.getByText('0:01')).toBeVisible({ timeout: 10_000 });
  await recorder.getByRole('button', { name: 'Stop recording' }).click();
  await expect(composer).toHaveValue(`First, ${tidied(STUB_TRANSCRIPT)}`, { timeout: 15_000 });

  // The composer types into the terminal: the shim's shell runs it.
  await composer.fill('echo chat-$((6*7))');
  await page.keyboard.press('Enter');
  await toggle.getByRole('button', { name: 'Terminal' }).click();
  await expect.poll(() => screenText(page), { timeout: 15_000 }).toContain('chat-42');
});

test('a file a turn changed opens from its row in the chat, as what the turn wrote', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatfile');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatfile');
  const sessionId = await createSession(api, box.id, installationId);
  appendTranscript(box.host, sessionId, [
    entry('user', 'u1', 'Write the curation prompt'),
    entry('assistant', 'a1', [
      {
        type: 'tool_use',
        id: 'w1',
        name: 'Write',
        input: {
          file_path: '/tmp/notes/curation-prompt.md',
          content: '# Curation prompt\n\nKeep the findings a reviewer would act on.\n',
        },
      },
    ]),
    entry('user', 'r1', [{ type: 'tool_result', tool_use_id: 'w1', content: 'File created' }]),
    entry('assistant', 'a2', [{ type: 'text', text: 'The prompt is written.' }]),
  ]);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  await expect(page.getByText('The prompt is written.')).toBeVisible();

  await page
    .locator('[data-slot="changed-file-row"]')
    .getByRole('button', { name: /curation-prompt\.md/ })
    .click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByRole('heading', { name: /curation-prompt\.md/ })).toBeVisible();
  await expect(viewer.getByText('/tmp/notes')).toBeVisible();
  // The lines are the diff library's, inside its shadow root, which a text locator reaches.
  await expect(viewer.getByText('Keep the findings a reviewer would act on.')).toBeVisible({
    timeout: 15_000,
  });

  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
});

/** A one-pixel PNG: the host checks a file's bytes are the type it claims. */
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('a chat message carries files: an image waits as its picture, then reach the prompt ahead of the words', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatfiles');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatfiles');
  const sessionId = await createSession(api, box.id, installationId);
  appendTranscript(box.host, sessionId, [entry('user', 'u1', 'Fix the empty wallet')]);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  const composer = await expectComposerClickable(page);

  // The paperclip's picker: the file waits on the message, nothing is sent yet.
  await page
    .locator('input[type="file"][aria-label="Attach files"]')
    .setInputFiles({ name: 'wallet-error.png', mimeType: 'image/png', buffer: PIXEL_PNG });
  const waiting = page
    .locator('[data-slot="chat-composer-attachments"]')
    .getByRole('img', { name: 'wallet-error.png' });
  await expect(waiting).toBeVisible();

  // The shim's shell is the agent here: the host pastes the file's path into
  // its prompt, then the words follow on the same line and Enter runs it.
  await composer.fill('; echo files-$((6*7))');
  await page.keyboard.press('Enter');
  await expect(waiting).toHaveCount(0, { timeout: 15_000 });
  await expect(composer).toHaveValue('');
  await toggle.getByRole('button', { name: 'Terminal' }).click();
  await expect.poll(() => screenText(page), { timeout: 15_000 }).toMatch(/\.png/);
  await expect.poll(() => screenText(page), { timeout: 15_000 }).toContain('files-42');
});

test('the chat covers a WebGL grid, and takes clicks over it', async ({ page }) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatgl');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatgl');
  const sessionId = await createSession(api, box.id, installationId);
  appendTranscript(box.host, sessionId, [entry('user', 'u1', 'Fix the empty wallet')]);

  // Off Linux the grid draws with WebGL (`terminal-webgl-policy.ts`), and its
  // link layer is a canvas that takes the pointer: once it reached over the
  // chat, and nothing in the chat could be clicked.
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }),
  );
  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.xterm canvas.xterm-link-layer')).toBeAttached();
  await toggle.getByRole('button', { name: 'Chat' }).click();
  await expect(page.locator('[data-slot="chat-user-message"]')).toBeVisible();

  await expectChatOnTop(page);
  await expectComposerClickable(page);
});

const TERMINAL_WAIT = 'Claude Code is waiting for you';
/** Octal escape for printf, so the command typed into the terminal is plain ASCII. */
const CURSOR = '\\342\\235\\257';

/** A session read as a chat, its terminal showing `dialog` as Claude Code draws it. */
async function sessionStoppedOn(
  page: Page,
  { name, dialog, entries }: { name: string; dialog: string[]; entries: string[] },
): Promise<string> {
  const { api, user } = await signedUpContext(`fleetchat${name}`);
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, `chat${name}`);
  const sessionId = await createSession(api, box.id, installationId);
  appendTranscript(box.host, sessionId, entries);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  await expect(linkLive(page)).toBeVisible({ timeout: 120_000 });
  await showTerminal(page);
  await page.locator('.xterm').first().click();
  await page.keyboard.type(
    `clear; printf '${dialog.join('\\n')}\\n'; stty raw -echo; a=$(head -c 1); stty sane; clear; echo "GOT:$a"`,
  );
  await page.keyboard.press('Enter');
  await expect.poll(() => screenText(page)).toContain('1. Yes');
  // Until the host confirms that the agent waits.
  await expect
    .poll(async () => (await (await api.get(`/api/v1/sessions/${sessionId}`)).json()).state, {
      timeout: 60_000,
    })
    .toBe('waiting-on-you');
  return sessionId;
}

test('a dialog the chat cannot show takes the composer away and leads to the terminal', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const sessionId = await sessionStoppedOn(page, {
    name: 'plan',
    dialog: [
      ' Would you like to proceed?',
      '',
      ` ${CURSOR} 1. Yes, and use auto mode`,
      '   2. Yes, manually approve edits',
      '   3. Tell Claude what to change',
      '',
      ' ctrl+g to edit in Vim · esc to cancel',
    ],
    entries: [entry('user', 'u1', 'Plan the wallet fix')],
  });

  // Opened afresh, as from the Inbox: on the chat, which says the agent waits.
  await page.goto(`/sessions/${sessionId}`);
  await expect(page.getByText(TERMINAL_WAIT)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('textbox', { name: 'Message Claude Code' })).toBeHidden();
  await page.getByRole('button', { name: /Open Terminal/ }).click();
  await expect.poll(() => screenText(page)).toContain('Yes, manually approve edits');
  await expect(page.getByText(TERMINAL_WAIT)).toBeHidden();
});

test('a session stopped on a permission opens on its card, never on the one for the terminal', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const sessionId = await sessionStoppedOn(page, {
    name: 'permission',
    dialog: [
      '\\342\\224\\200'.repeat(40),
      ' Bash command',
      '',
      '   pnpm generate:api-client',
      '   Regenerate the typed API client',
      '',
      ' Do you want to proceed?',
      ` ${CURSOR} 1. Yes`,
      '   2. Yes, and don\\047t ask again for pnpm commands',
      '   3. No, and tell Claude what to do differently (esc)',
      '',
    ],
    entries: [
      entry('user', 'u1', 'Regenerate the client'),
      entry('assistant', 'a1', [
        {
          type: 'tool_use',
          id: 't1',
          name: 'Bash',
          input: { command: 'pnpm generate:api-client' },
        },
      ]),
    ],
  });

  // Every frame counts: the wrong card used to stand for a few hundred
  // milliseconds, until the dialog had been read off the terminal.
  await page.addInitScript((wrong) => {
    const seen = window as unknown as { sawWrongCard: boolean };
    seen.sawWrongCard = false;
    const look = () => {
      if (document.body?.innerText.includes(wrong)) seen.sawWrongCard = true;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, TERMINAL_WAIT);
  const sawWrongCard = () =>
    page.evaluate(() => (window as unknown as { sawWrongCard: boolean }).sawWrongCard);
  const allow = page.getByRole('button', { name: /Allow once/ });
  for (let open = 0; open < 3; open++) {
    await page.goto(`/sessions/${sessionId}`);
    await expect(allow).toBeVisible({ timeout: 60_000 });
    expect(await sawWrongCard()).toBe(false);
  }

  // Answered, then to the terminal and back before the host has heard.
  await allow.click();
  await showTerminal(page);
  await expect.poll(() => screenText(page)).toContain('GOT:');
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.waitForTimeout(5_000);
  expect(await sawWrongCard()).toBe(false);
});

test('the chat is where the reader left it after a visit to the terminal, and nothing in the bar moves', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatplace');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatplace');
  const sessionId = await createSession(api, box.id, installationId);
  appendTranscript(box.host, sessionId, longTurns('history', 12));
  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  await expect(page.getByText('history answer 11.')).toBeInViewport({ timeout: 120_000 });

  const views = page.getByRole('group', { name: 'How to read this session' });
  await expect(views.getByRole('button').first()).toHaveAccessibleName('Chat');
  const read = page.getByText('history answer 7.');
  await page.getByText('history answer 11.').hover();
  await page.mouse.wheel(0, -900);
  await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
  // Until the wheel's smooth scroll has settled.
  await page.waitForTimeout(1_500);
  const before = [await read.boundingBox(), await views.boundingBox()];

  await showTerminal(page);
  await expect(read).toBeHidden();
  expect(await views.boundingBox()).toEqual(before[1]);
  // From the first frame it is back: nothing rises or scrolls into place.
  await views.getByRole('button', { name: 'Chat' }).click();
  expect([await read.boundingBox(), await views.boundingBox()]).toEqual(before);
});

test('a host slow to answer never shows the terminal first, and what was typed meanwhile is kept', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatslow');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatslow');
  const sessionId = await createSession(api, box.id, installationId);
  appendTranscript(box.host, sessionId, longTurns('slow', 3));
  await signInAs(page, user);
  // Longer than a pane waits for an attached host to send its chat.
  await page.routeWebSocket(/\/relay\/attach/, async (socket) => {
    await new Promise((answered) => setTimeout(answered, 9_000));
    socket.connectToServer();
  });
  await page.goto(`/sessions/${sessionId}`);
  const field = page.getByPlaceholder('Message Claude Code');
  await field.fill('typed while it loads');
  await field.press('Enter');
  await expect(page.getByText('Not sent yet')).toBeVisible();
  await page.evaluate(() => {
    const state = window as unknown as { chatLeft: boolean };
    state.chatLeft = false;
    const look = () => {
      const cover = document.querySelector('textarea[placeholder="Message Claude Code"]');
      if (!cover?.checkVisibility()) state.chatLeft = true;
      requestAnimationFrame(look);
    };
    look();
  });
  await expect(page.getByText('slow answer 2.')).toBeInViewport({ timeout: 60_000 });
  await expect(page.getByText('Not sent yet')).toBeHidden();
  await expect(field).toHaveValue('typed while it loads');
  expect(await page.evaluate(() => (window as unknown as { chatLeft: boolean }).chatLeft)).toBe(
    false,
  );
});

test('a session opened in the middle of its start gets to its chat with no terminal before it', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatstart');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatstart');
  await signInAs(page, user);
  // A repository step far longer than a pane waits for its chat.
  box.host.exec(
    `real="$(command -v git)"; printf '#!/bin/sh\\nsleep 2\\nexec %s "$@"\\n' "$real" > "$HOME/bin/git"; chmod +x "$HOME/bin/git"`,
  );
  const sessionId = await createSession(api, box.id, installationId);
  // The row opens before the clone: a page loaded now did not watch the start.
  await waitForLifecycle(api, sessionId, 'open');
  await page.addInitScript(() => {
    const seen = window as unknown as { terminalSeen: boolean };
    seen.terminalSeen = false;
    const look = () => {
      const grid = document.querySelector('.xterm');
      const box = grid?.getBoundingClientRect();
      const top = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (top && grid?.contains(top)) seen.terminalSeen = true;
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto(`/sessions/${sessionId}`);
  await expect(page.getByText('Starting your session')).toBeVisible();
  await expect(page.getByText('Nothing said yet')).toBeVisible({ timeout: 90_000 });
  appendTranscript(box.host, sessionId, longTurns('started', 2));
  await expect(page.getByText('started answer 1.')).toBeInViewport({ timeout: 30_000 });
  expect(
    await page.evaluate(() => (window as unknown as { terminalSeen: boolean }).terminalSeen),
  ).toBe(false);
});

test('a guest on a view-only link reads the chat, with no composer', async ({ browser }) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const owner = await signedUpContext('chatsharer');
  await turnOnForEveryone(owner.api, 'session_chat_view');
  const installationId = await connectInstallation(owner.api);
  const [box] = await pairedHosts(owner.api, 1, 'chatshare');
  const sessionId = await createSession(owner.api, box.id, installationId);
  appendTranscript(box.host, sessionId, [
    entry('user', 'u1', 'Fix the empty wallet'),
    entry('assistant', 'a1', [{ type: 'text', text: 'Found it: `reduce` had no initial value.' }]),
  ]);
  const put = await owner.api.put(`/api/v1/sessions/${sessionId}/share`, {
    data: { audience: 'link', access: 'read', lifetime: '1h' },
    failOnStatusCode: false,
  });
  expect(put.status(), await put.text()).toBe(200);
  const { slug } = (await put.json()) as { slug: string };

  // Once the chat was never sent through a share, so a guest had the grid alone.
  const guest = await signedUpContext('chatguest');
  const page = await (await browser.newContext({ baseURL: WEB_URL })).newPage();
  await signInAs(page, guest.user);
  await page.goto(`/s/${slug}`);
  await expect(page.getByText('View only', { exact: true })).toBeVisible();
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('Fix the empty wallet'),
  ).toBeVisible();
  await expect(page.getByText('had no initial value.')).toBeVisible();
  await expectChatOnTop(page);
  await expect(page.getByRole('button', { name: 'Dictate' })).toHaveCount(0);

  // The grid cannot scroll for a watcher (the wheel is tmux's, on a pane they
  // only watch); the chat is where they read back, so it scrolls as a member's does.
  await expectChatFollows(page, (lines) => appendTranscript(box.host, sessionId, lines), {
    composer: false,
  });
});

test("the composer's / menu offers Claude Code's commands and the project's skills, read on the host, mid-sentence too", async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatslash');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatslash');
  const sessionId = await createSession(api, box.id, installationId);
  // The runner reads the project's skills where the agent runs, the
  // session's checkout: a folder inside the one its tmux session opened in.
  // They are written before the page attaches, when the runner reads them.
  let checkout = '';
  await expect
    .poll(
      () => {
        try {
          checkout = box.host
            .exec(
              `cd "$(tmux -L oppenheimer display-message -p -t opp-${sessionId} '#{session_path}')" && git -C */ rev-parse --show-toplevel`,
            )
            .trim();
        } catch {
          checkout = '';
        }
        return checkout;
      },
      { timeout: 120_000 },
    )
    .not.toBe('');
  const skill = Buffer.from(
    '---\nname: ship-it\ndescription: Merge the branch once CI is green.\n---\n# Ship it\n',
  ).toString('base64');
  box.host.exec(
    `mkdir -p ${checkout}/.claude/skills/ship && echo ${skill} | base64 -d > ${checkout}/.claude/skills/ship/SKILL.md`,
  );
  appendTranscript(box.host, sessionId, [entry('user', 'u1', 'Fix the empty wallet')]);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  const composer = await expectComposerClickable(page);

  await composer.fill('/');
  const menu = page.getByRole('listbox', { name: 'Commands you can run' });
  await expect(menu.getByRole('option', { name: 'Use /compact' })).toBeVisible();
  await expect(menu.getByRole('option', { name: 'Use /ship-it' })).toBeVisible();
  await expect(menu.getByText('Merge the branch once CI is green.')).toBeVisible();

  // Typing narrows it; Enter completes the command, and sends nothing yet.
  await composer.fill('/shi');
  await page.keyboard.press('Enter');
  await expect(composer).toHaveValue('/ship-it ');
  await expect(menu).toBeHidden();

  // A skill named mid-sentence opens it too, with the project's skills alone:
  // Claude Code's own commands run only as the whole message. Tab picks there;
  // Enter would send, since a `/word` mid-sentence may be a path.
  await composer.fill('Then run /shi');
  await expect(menu.getByRole('option', { name: 'Use /ship-it' })).toBeVisible();
  await expect(menu.getByRole('option', { name: 'Use /compact' })).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(composer).toHaveValue('Then run /ship-it ');
  await expect(menu).toBeHidden();
  await composer.fill('the logs are in /shi');
  await expect(menu.getByRole('option', { name: 'Use /ship-it' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(composer).toHaveValue('');
});

test('Ctrl+F finds words in the conversation, opens the turn they are folded in and lands on them', async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatfind');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatfind');
  const sessionId = await createSession(api, box.id, installationId);
  // The match is in the first turn, in the words it folds once it settles.
  appendTranscript(box.host, sessionId, [
    entry('user', 'f-u', 'Open the release pull request'),
    entry('assistant', 'f-a1', [
      { type: 'text', text: 'Opened **pull request** 58 for the release.' },
    ]),
    entry('assistant', 'f-a2', [
      { type: 'tool_use', id: 'f-t', name: 'Bash', input: { command: 'git push' } },
    ]),
    entry('user', 'f-r', [{ type: 'tool_result', tool_use_id: 'f-t', content: 'ok' }]),
    entry('assistant', 'f-a3', [{ type: 'text', text: 'Pushed.' }]),
    ...longTurns('later', 30),
  ]);

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  await expect(page.getByText(/^later answer 29\./)).toBeVisible();
  await expect(page.getByText(/for the release\./)).toHaveCount(0);

  await page.getByPlaceholder(/^Message/).focus();
  await page.keyboard.press('ControlOrMeta+f');
  const find = page.getByRole('search', { name: 'Find in chat' });
  // Across the bold: the count reads the reply as it is drawn.
  await find.getByRole('textbox').fill('opened pull request');
  await expect(find.getByText('1 of 1')).toBeVisible();
  await expect(page.getByText(/for the release\./)).toBeInViewport();

  // It opens on the newest match, and Enter steps back to the one before.
  await find.getByRole('textbox').fill('later answer 1');
  await expect(find.getByText('11 of 11')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(find.getByText('10 of 11')).toBeVisible();
  await expect(page.getByText(/^later answer 18\./)).toBeInViewport();
  // The matches are painted, the one it is on apart from the rest.
  const painted = await page.evaluate(() => {
    // A Map of Sets in the browser; this lib types neither with its methods.
    const registry = CSS.highlights as unknown as Map<string, Set<Range>>;
    return {
      all: registry.get('chat-find')?.size ?? 0,
      current: registry.get('chat-find-current')?.size ?? 0,
    };
  });
  expect(painted).toEqual({ all: 10, current: 1 });

  await page.keyboard.press('Escape');
  await expect(find).toHaveCount(0);
});

test("the messages stand in the chat's margin as marks: pointing previews one, pressing goes to it", async ({
  page,
}) => {
  const up = await fetch(WEB_URL).then(
    (response) => response.ok,
    () => false,
  );
  test.skip(!up, `the console is not running on ${WEB_URL}`);

  const { api, user } = await signedUpContext('fleetchatmarks');
  await turnOnForEveryone(api, 'session_chat_view');
  const installationId = await connectInstallation(api);
  const [box] = await pairedHosts(api, 1, 'chatmarks');
  const sessionId = await createSession(api, box.id, installationId);
  // More turns than the host sends at first, or than the chat draws.
  appendTranscript(box.host, sessionId, longTurns('early', 50));

  await signInAs(page, user);
  await page.goto(`/sessions/${sessionId}`);
  const toggle = page.getByRole('group', { name: 'How to read this session' });
  await expect(toggle).toBeVisible({ timeout: 120_000 });
  await toggle.getByRole('button', { name: 'Chat' }).click();
  await expect(page.getByText(/^early answer 49\./)).toBeInViewport();

  const strip = page.getByRole('navigation', { name: 'Messages in this chat' });
  const mark = (at: number) =>
    strip.getByRole('button', { name: `early question ${at}`, exact: true });
  await expect(mark(49)).toHaveAttribute('aria-current', 'location');

  // Going to the first mark reaches the chat's top, which brings the turns before it.
  await strip.getByRole('button').first().click();
  await expect(strip.getByRole('button')).toHaveCount(50);
  await page.getByRole('button', { name: 'Jump to latest' }).click();
  await expect(mark(49)).toHaveAttribute('aria-current', 'location');

  await expect(page.getByText(/^early answer 2\./)).toHaveCount(0);
  await mark(2).hover();
  const card = page.locator('[data-slot="chat-navigator-card"]');
  await expect(card).toContainText('early question 2');
  await expect(card).toContainText('early answer 2.');
  await mark(2).click();
  await page.mouse.move(700, 300);
  await expect(card).toBeHidden();
  await expect(
    page.locator('[data-slot="chat-user-message"]').getByText('early question 2', { exact: true }),
  ).toBeInViewport();
  await expect(mark(2)).toHaveAttribute('aria-current', 'location');

  // The chat does not pull the reader back as the agent goes on, and a wheel
  // over the marks scrolls the chat.
  appendTranscript(box.host, sessionId, longTurns('late', 1));
  await expect(strip.getByRole('button')).toHaveCount(51);
  await expect(mark(2)).toHaveAttribute('aria-current', 'location');
  await mark(2).hover();
  await page.mouse.wheel(0, 1_500);
  await expect(mark(2)).not.toHaveAttribute('aria-current', 'location');

  // A pane too short for every mark scrolls the strip to the current one,
  // whole, down to the last; and again when the strip was hidden meanwhile.
  await mark(30).click();
  await page.setViewportSize({ width: 1280, height: 420 });
  await expect(mark(30)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 800, height: 420 });
  await expect(strip).toBeHidden();
  await page.getByRole('button', { name: 'Jump to latest' }).click();
  await page.setViewportSize({ width: 1280, height: 420 });
  await expect(strip.getByRole('button').last()).toBeInViewport({ ratio: 1 });
});
