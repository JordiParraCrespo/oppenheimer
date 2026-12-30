import { expect, type Page, test, type WebSocketRoute } from '@playwright/test';
import { query } from '../../support/db';
import { connectInstallation, createSession, pairHost } from '../../support/sessions';
import { linkLive, provisionedUser, signInAs } from '../../support/web';

/**
 * The session screen, `/sessions/{id}`, in each state the URL can land on —
 * without a runner. Pairing here is a keypair and a row (`support/sessions.ts`),
 * so a session stays `starting` for ever, and two things stand in for the
 * runner, and only those:
 *
 * - **The lifecycle a runner would report** is written to the session's row —
 *   `open` once it has built the worktree, `stoppedAt` once tmux is gone —
 *   because only a runner's link can set it. Pairing, the installation, the
 *   session and the attach ticket all go through the real API.
 * - **The relay's attach socket**, in the one test about what the terminal
 *   draws, is answered in the browser (`page.routeWebSocket`) with a recorded
 *   transcript in the runner link's wire format, because the console always
 *   builds the real `AttachSessionStream`.
 *
 * The same screen on a real runner, through the real relay, is
 * `tests/fleet/console.spec.ts`.
 */

/** The grid, read off xterm's DOM renderer. */
function grid(page: Page) {
  return page.locator('.xterm-rows');
}

/**
 * Keep xterm on its DOM renderer, whose cells are text a test can read. WebGL
 * draws the same grid onto a canvas; `terminal-runtime.ts` falls back to the
 * DOM renderer whenever a WebGL2 context cannot be had, which is the path this
 * takes.
 */
async function withoutWebgl(page: Page) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      ...rest: unknown[]
    ) {
      if (kind === 'webgl2') return null;
      return (original as (...args: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof original;
  });
}

/** What a runner reports once it has built the worktree and started tmux. */
async function markOpen(sessionId: string) {
  await query(`UPDATE "work_session" SET "state" = 'open' WHERE "id" = $1`, [sessionId]);
}

/** What a runner reports once the session's tmux is gone and its checkouts are kept. */
async function markStopped(sessionId: string) {
  await query(`UPDATE "work_session" SET "stoppedAt" = now() WHERE "id" = $1`, [sessionId]);
}

const ESC = '\u001b[';
/** A short recorded session, with the colours a real agent emits. */
const TRANSCRIPT = [
  `${ESC}90m[tmux] attached to session e2e — window 0${ESC}0m\r\n`,
  `${ESC}34m$ ${ESC}0mpnpm arch\r\n`,
  `${ESC}32m✓${ESC}0m packages/frontend — no boundary violations\r\n`,
  `${ESC}34m$ ${ESC}0m`,
];

test.describe('Session screen', () => {
  test('a session the host has not built waits, and an open one on an offline host says so', async ({
    page,
  }) => {
    test.slow();
    const owner = await provisionedUser('sessionstates');
    const hostId = await pairHost(owner.api, 'Quiet box');
    const installationId = await connectInstallation(owner.api);
    const sessionId = await createSession(owner.api, hostId, installationId);

    await signInAs(page, owner.user);
    await page.goto(`/sessions/${sessionId}`);

    // `starting`: no PTY yet, so its chat says the start is on its way, and
    // Terminal holds the steps rather than a terminal.
    await expect(page.getByText('Starting your session')).toBeVisible();
    await page.getByRole('button', { name: 'Terminal', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Starting your session' })).toBeVisible();
    // The steps are the host's, starting with reaching it.
    await expect(page.getByText('Connect to Quiet box')).toBeVisible();
    await expect(page.getByText('Start Claude Code')).toBeVisible();
    await expect(page.getByText('Working…')).toBeVisible();
    await expect(page.locator('.xterm')).toHaveCount(0);

    // `open`: a terminal, whose attach socket is the real relay's. The host
    // holds no link, so the relay answers `host_offline` and the pane says so
    // and offers the way to fix it, rather than sitting on "Connecting".
    await markOpen(sessionId);
    await page.reload();
    await expect(page.locator('.xterm')).toBeVisible();
    await expect(page.getByText('Quiet box is offline')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'How to fix' })).toBeVisible();

    // `stoppedAt`: over, and the pane says where the work is.
    await markStopped(sessionId);
    await page.reload();
    await expect(page.getByText('This session has stopped. Its work is on')).toBeVisible();
    await expect(page.locator('.xterm')).toHaveCount(0);
    await page.getByRole('link', { name: 'New session' }).last().click();
    await expect(page).toHaveURL(/\/sessions\/new$/);

    await owner.api.dispose();
  });

  test('a session started on a task opens on its chat, with what was sent and what its start waits on', async ({
    page,
  }) => {
    const owner = await provisionedUser('sessiontask');
    const hostId = await pairHost(owner.api, 'Away box');
    const installationId = await connectInstallation(owner.api);
    const prompt = 'Fix the empty wallet';
    const sessionId = await createSession(owner.api, hostId, installationId, { prompt });

    await signInAs(page, owner.user);
    await page.goto(`/sessions/${sessionId}`);

    const sent = page.locator('[data-slot="chat-user-message"]');
    await expect(sent).toContainText(prompt);
    await expect(page.locator('[data-slot="turn-header"]')).toContainText(
      /Away box is offline|Waiting for the host/,
    );
    await expect(page.locator('.xterm')).toHaveCount(0);

    await owner.api.dispose();
  });

  test('the terminal draws what the stream sends, echoes keys, and gives way when it stops', async ({
    page,
  }) => {
    test.slow();
    const owner = await provisionedUser('sessionstream');
    const hostId = await pairHost(owner.api, 'Stream box');
    const installationId = await connectInstallation(owner.api);
    const sessionId = await createSession(owner.api, hostId, installationId);
    await markOpen(sessionId);

    // The relay, stood in for: attach, replay the transcript, then behave like
    // a shell — echo what was typed, answer Enter with a new prompt. Control
    // frames from the console are kept to assert on.
    const controls: { type?: string }[] = [];
    let relay: WebSocketRoute | undefined;
    await page.routeWebSocket(/\/api\/v1\/relay\/attach/, (socket) => {
      relay = socket;
      socket.onMessage((message) => {
        if (typeof message === 'string') {
          controls.push(JSON.parse(message) as { type?: string });
          return;
        }
        const typed = message.toString('utf8');
        socket.send(Buffer.from(typed === '\r' ? `\r\n${ESC}34m$ ${ESC}0m` : typed));
      });
      socket.send(JSON.stringify({ type: 'attached', window: 0 }));
      for (const chunk of TRANSCRIPT) socket.send(Buffer.from(chunk));
    });
    await withoutWebgl(page);

    await signInAs(page, owner.user);
    await page.goto(`/sessions/${sessionId}`);

    await expect(linkLive(page)).toBeVisible();
    await expect(grid(page)).toContainText('[tmux] attached to session e2e — window 0');
    await expect(grid(page)).toContainText('✓ packages/frontend — no boundary violations');

    // A key is drawn because the far end sent it back, not because the
    // browser drew it.
    await page.locator('.xterm').click();
    await page.keyboard.type('echo e2e-typed');
    await expect(grid(page)).toContainText('$ echo e2e-typed');

    expect(controls.some((frame) => frame.type === 'resize')).toBe(true);
    await expect.poll(() => controls.some((frame) => frame.type === 'credit')).toBe(true);

    // The host stops the session: the relay says so and closes. The console
    // refetches, finds it stopped, and the terminal gives way.
    await markStopped(sessionId);
    relay?.send(JSON.stringify({ type: 'closed', reason: 'stopped' }));
    await relay?.close({ code: 4410, reason: 'stopped' });
    await expect(page.getByText('This session has stopped. Its work is on')).toBeVisible();
    await expect(page.locator('.xterm')).toHaveCount(0);

    await owner.api.dispose();
  });

  test('the side pane opens a bot and another session beside the session, and keeps them', async ({
    page,
  }) => {
    // The host never links (a paired row with no runner), so it lists no
    // shells and the launcher offers no Terminal; a bot and another session
    // need no host of this session's.
    const owner = await provisionedUser('sessionside');
    const hostId = await pairHost(owner.api, 'Quiet box');
    const installationId = await connectInstallation(owner.api);
    const sessionId = await createSession(owner.api, hostId, installationId);
    const otherId = await createSession(owner.api, hostId, installationId);
    await markOpen(sessionId);
    await owner.api.patch(`/api/v1/sessions/${otherId}`, { data: { name: 'Other work' } });
    await owner.api.put('/api/v1/model-providers/glm', { data: { apiKey: 'e2e-placeholder' } });
    await owner.api.post('/api/v1/bots', { data: { name: 'Side Bot', provider: 'glm' } });

    await signInAs(page, owner.user);
    await page.goto(`/sessions/${sessionId}`);
    await page.getByRole('button', { name: 'Show side pane' }).click();
    const pane = page.getByRole('complementary', { name: 'Side pane' });
    const launcher = pane.getByRole('list', { name: 'Open beside this session' });
    await expect(launcher).toBeVisible();
    await expect(launcher.getByRole('button', { name: /^Terminal/ })).toHaveCount(0);

    await launcher.getByRole('button', { name: 'Side chats' }).click();
    await expect(pane.getByRole('button', { name: /^Another agent/ })).toHaveCount(0);
    await pane.getByRole('button', { name: 'A bot' }).click();
    await pane.getByRole('option', { name: /Side Bot/ }).click();
    await expect(pane.getByRole('tab', { name: 'Side Bot' })).toBeVisible();
    await expect(pane.getByRole('textbox', { name: 'Message Side Bot' })).toBeVisible();

    await pane.getByRole('button', { name: 'Open something else' }).click();
    await pane.getByRole('button', { name: 'Side chats' }).click();
    await pane.getByRole('button', { name: /^Another session/ }).click();
    await pane.getByRole('option', { name: /Other work/ }).click();
    await expect(pane.getByRole('tab', { name: 'Other work' })).toBeVisible();

    // Both tabs come back on this device; closing the shown one shows the other.
    await page.reload();
    await expect(pane.getByRole('tab', { name: 'Side Bot' })).toBeVisible();
    await pane.getByRole('button', { name: 'Close Other work' }).click();
    await expect(pane.getByRole('tab', { name: 'Other work' })).toHaveCount(0);
    await expect(pane.getByRole('textbox', { name: 'Message Side Bot' })).toBeVisible();

    await owner.api.dispose();
  });

  test('opening sessions keeps each as a tab, and closing the one on screen shows its neighbour', async ({
    page,
  }) => {
    // The tabs are this device's: arriving on a session
    // opens its tab, they come back after a reload, and closing the tab on
    // screen goes to the next one, then to New session after the last.
    const owner = await provisionedUser('sessiontabs');
    const hostId = await pairHost(owner.api, 'Quiet box');
    const installationId = await connectInstallation(owner.api);
    const firstId = await createSession(owner.api, hostId, installationId);
    const secondId = await createSession(owner.api, hostId, installationId);
    await owner.api.patch(`/api/v1/sessions/${firstId}`, { data: { name: 'First tab' } });
    await owner.api.patch(`/api/v1/sessions/${secondId}`, { data: { name: 'Second tab' } });

    await signInAs(page, owner.user);
    const tabs = page.getByRole('navigation', { name: 'Open sessions' });
    await page.goto(`/sessions/${firstId}`);
    await expect(tabs.getByRole('link', { name: 'First tab' })).toBeVisible();
    await page.goto(`/sessions/${secondId}`);
    await expect(tabs.getByRole('link', { name: 'First tab' })).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Second tab' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await tabs.getByRole('link', { name: 'First tab' }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${firstId}$`));
    await page.reload();
    await tabs.getByRole('button', { name: 'Close First tab' }).click();
    await expect(page).toHaveURL(new RegExp(`/sessions/${secondId}$`));
    await expect(tabs.getByRole('link', { name: 'First tab' })).toHaveCount(0);

    await tabs.getByRole('button', { name: 'Close Second tab' }).click();
    await expect(page).toHaveURL(/\/sessions\/new$/);

    await owner.api.dispose();
  });

  test('an id that does not exist is a not-found page with the way to a new session', async ({
    page,
  }) => {
    const owner = await provisionedUser('sessionmissing');
    await signInAs(page, owner.user);

    await page.goto('/sessions/00000000-0000-4000-8000-000000000000');

    // A 404 is a destination that will never exist, not a failure to retry.
    await expect(page.getByText('That page does not exist')).toBeVisible();
    await expect(page.locator('.xterm')).toHaveCount(0);
    await page.getByRole('link', { name: 'New session' }).last().click();
    await expect(page).toHaveURL(/\/sessions\/new$/);

    await owner.api.dispose();
  });

  test("the side pane's Browser tab says when the session's host is away", async ({ page }) => {
    // Pairing here is a row with no runner, so the host never links: the
    // ports read answers that it is offline, and the tab says so rather than
    // waiting for a dev server.
    const owner = await provisionedUser('sessionbrowser');
    const hostId = await pairHost(owner.api, 'Quiet box');
    const installationId = await connectInstallation(owner.api);
    const sessionId = await createSession(owner.api, hostId, installationId);
    await markOpen(sessionId);

    await signInAs(page, owner.user);
    await page.goto(`/sessions/${sessionId}`);
    await page.getByRole('button', { name: 'Show side pane' }).click();
    const pane = page.getByRole('complementary', { name: 'Side pane' });
    await pane.getByRole('button', { name: 'Browser' }).click();
    await expect(pane.getByText('The host is offline')).toBeVisible();
    await expect(pane.getByText('The preview comes back when the host reconnects.')).toBeVisible();
  });
});
