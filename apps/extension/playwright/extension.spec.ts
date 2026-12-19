import type { Worker } from '@playwright/test';
import type { StoredState } from '../src/sessions/store';
import { blocked, completed, expect, failed, running, test } from './fixtures';

const stored = (worker: Worker) =>
  worker.evaluate(async () => ({
    ...((await chrome.storage.local.get(null)) as Partial<StoredState>),
    badge: await chrome.action.getBadgeText({}),
  }));

test('learns the sessions endpoint from claude.ai/code and counts what needs you', async ({
  context,
  claude,
  worker,
}) => {
  claude.sessions = [
    running('s1', 'Port the extension'),
    blocked('s2', 'Fix login'),
    completed('s3', 'Docs'),
  ];

  const page = await context.newPage();
  await page.goto('https://claude.ai/code');

  await expect
    .poll(async () => (await stored(worker)).endpoint)
    .toMatchObject({
      url: 'https://claude.ai/v1/code/sessions?limit=20',
      from: 'page',
      headers: { 'anthropic-beta': 'ccr-byoc-2025-07-29', 'x-organization-uuid': 'org-1' },
    });
  const state = await stored(worker);
  expect(state.badge).toBe('1');
});

test('polls on its own, and counts a session that comes to need you', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  claude.sessions = [running('s1', 'Port the extension'), running('s2', 'Fix login')];
  const page = await context.newPage();
  await page.goto('https://claude.ai/code');
  // Learned from the page, not only listed: the extension's own probe at
  // install can list first, and closing the page then can lose its request,
  // whose headers the poll below must carry.
  await expect.poll(async () => (await stored(worker)).endpoint?.from).toBe('page');
  await expect.poll(async () => (await stored(worker)).status?.ok).toBe(true);
  await page.close();

  claude.sessions = [blocked('s1', 'Port the extension'), failed('s2', 'Fix login')];
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();

  const needsYou = popup.getByRole('region', { name: 'Needs you' });
  await expect(needsYou).toContainText('Port the extension');
  await expect(needsYou).toContainText('Fix login');
  const state = await stored(worker);
  expect(state.badge).toBe('2');
  // The poll asks with the headers claude.ai's own request carried.
  expect(claude.requests.at(-1)?.headers).toMatchObject({
    'anthropic-beta': 'ccr-byoc-2025-07-29',
    'x-organization-uuid': 'org-1',
  });
});

test('the popup is clear when nothing needs you, and keeps finished work in Done', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  claude.sessions = [running('s1', 'Port the extension'), completed('s2', 'Write docs')];
  const page = await context.newPage();
  await page.goto('https://claude.ai/code');
  await expect.poll(async () => (await stored(worker)).status?.ok).toBe(true);

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByText("You're clear")).toBeVisible();
  await expect(popup.getByText('1 session is still running.', { exact: false })).toBeVisible();
  await expect(popup.getByText('Write docs')).toBeHidden();

  await popup.getByRole('button', { name: /Done/ }).click();
  await expect(popup.getByText('Write docs')).toBeVisible();
});

test('search filters both views by repository and title while a check updates the list', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  const config = {
    sources: [{ type: 'git_repository', url: 'https://github.com/studio/web.git' }],
  };
  claude.sessions = [
    { ...blocked('s1', 'Fix login'), config },
    running('s2', 'İ😀 Migrate data'),
    completed('s4', 'Refactor the authentication middleware and add the integration suite'),
    { ...completed('s3', 'Web docs for the web app'), config },
  ];
  const page = await context.newPage();
  await page.goto('https://claude.ai/code');
  await expect.poll(async () => (await stored(worker)).status?.ok).toBe(true);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  const search = popup.getByRole('searchbox');
  await search.fill('😀');
  await expect(popup.locator('mark')).toHaveText('😀');
  await search.fill('STUDIO');
  await expect(popup.locator('mark')).toHaveText('studio');
  await expect(popup.getByRole('link', { name: /Fix login/ })).toHaveAttribute(
    'href',
    'https://claude.ai/code/s1',
  );
  await expect(popup.getByText('İ😀 Migrate data')).toBeHidden();
  await popup.getByRole('button', { name: /Done/ }).click();
  await expect(popup.getByText('Web docs for the web app')).toBeVisible();
  // A match past where a long title is cut still shows while searching.
  await search.fill('suite');
  await expect(popup.getByText('suite', { exact: true })).toBeInViewport();
  // Every occurrence is marked, in the title twice and in the repository.
  await search.fill('web');
  await expect(popup.locator('mark')).toHaveText(['Web', 'web', 'web']);
  await search.fill('login');
  await expect(popup.getByText('No matching sessions')).toBeVisible();
  claude.sessions = [completed('s1', 'Fix login'), completed('s3', 'Web docs for the web app')];
  await popup.getByRole('button', { name: 'Check now' }).click();
  await expect(popup.getByText('Fix login')).toBeVisible();
  await expect(search).toHaveValue('login');
  await popup.getByRole('button', { name: 'Clear search' }).click();
  await expect(popup.getByText('Web docs for the web app')).toBeVisible();
});

test('a row copies the command that brings the session into a terminal', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  claude.sessions = [blocked('session_01abc', 'Fix login')];
  const page = await context.newPage();
  await page.goto('https://claude.ai/code');
  await expect.poll(async () => (await stored(worker)).status?.ok).toBe(true);

  const popup = await context.newPage();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByText('Fix login').hover();
  await popup.getByRole('button', { name: 'Copy command' }).click();

  await expect(popup.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await popup.evaluate(() => navigator.clipboard.readText())).toBe(
    'claude --teleport session_01abc',
  );
});

test('tells you to sign in when claude.ai refuses', async ({ context, worker, extensionId }) => {
  await context.route('https://claude.ai/v1/**', (route) =>
    route.fulfill({ status: 401, json: {} }),
  );
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();

  await expect(popup.getByText('Sign in to claude.ai in this Chrome')).toBeVisible();
  expect((await stored(worker)).badge).toBe('');
});

test('reports what it tracks to the Oppenheimer it is connected to', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'POST',
  };
  const reports: Array<{ authorization?: string; body: unknown }> = [];
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    reports.push({ authorization: request.headers().authorization, body: request.postDataJSON() });
    return route.fulfill({ headers: cors, json: { matched: 1 } });
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );

  claude.sessions = [
    blocked('session_01FixLogin00', 'Fix login'),
    running('session_01PortExt000', 'Port the extension'),
  ];
  const page = await context.newPage();
  await page.goto('https://claude.ai/code');

  // It reports after every check, and a check that ran before the page was
  // read tracked nothing yet: wait for the report that carries the sessions.
  await expect
    .poll(() => reports.at(-1))
    .toEqual({
      authorization: 'Bearer oppenheimer_pat_test',
      body: {
        sessions: expect.arrayContaining([
          { cloudSessionId: 'session_01FixLogin00', state: 'needs-input' },
          { cloudSessionId: 'session_01PortExt000', state: 'running' },
        ]),
      },
    });

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByText('Reporting to localhost:3001 · 1 launched there')).toBeVisible();
});

test('reads every page of the list, and keeps what a failed page did not show', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  claude.sessions = [running('s1', 'Port the extension')];
  claude.firstCursor = 'page-2';
  claude.pages = { 'page-2': { data: [blocked('s2', 'An older session')], next_cursor: null } };

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();
  await expect
    .poll(async () => Object.keys((await stored(worker)).sessions ?? {}).sort())
    .toEqual(['s1', 's2']);
  expect((await stored(worker)).badge).toBe('1');

  // The second page fails: the session only it shows is not taken for archived.
  claude.pages = {};
  await popup.getByRole('button', { name: 'Check now' }).click();
  await expect(popup.getByRole('button', { name: 'Check now' })).toBeEnabled();
  expect(Object.keys((await stored(worker)).sessions ?? {}).sort()).toEqual(['s1', 's2']);
});

test.describe('in Spanish', () => {
  test.use({ locale: 'es-ES' });

  test('speaks the reader’s language', async ({ context, claude, worker, extensionId }) => {
    claude.sessions = [blocked('s1', 'Arreglar el login')];
    const page = await context.newPage();
    await page.goto('https://claude.ai/code');
    await expect.poll(async () => (await stored(worker)).status?.ok).toBe(true);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.getByRole('heading', { name: 'Sesiones de Claude Code' })).toBeVisible();
    await expect(popup.getByRole('region', { name: 'Te necesitan' })).toContainText(
      'Arreglar el login',
    );
    await expect(popup.getByRole('button', { name: 'Comprobar ahora' })).toBeVisible();
  });
});

test('counts a session on your own hosts that comes to wait on you', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST',
  };
  const row = (state: string) => ({
    id: 'run-1',
    name: 'Codex on my laptop',
    state,
    cloudSessionId: null,
  });
  let rows = [row('working')];
  const reads: Array<string | undefined> = [];
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/v1/sessions') {
      reads.push(request.headers().authorization);
      return route.fulfill({ headers: cors, json: { data: rows, meta: { nextCursor: null } } });
    }
    return route.fulfill({ headers: cors, json: { matched: 0 } });
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );
  claude.sessions = [running('session_01PortExt000', 'Port the extension')];

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();
  // Nothing waits yet: the read is made with the token, and nothing is counted.
  await expect.poll(async () => (await stored(worker)).runnerWaiting).toBe(0);
  expect(reads.at(-1)).toBe('Bearer oppenheimer_pat_test');
  expect((await stored(worker)).badge).toBe('');

  rows = [row('waiting-on-you')];
  await popup.getByRole('button', { name: 'Check now' }).click();
  await expect.poll(async () => (await stored(worker)).badge).toBe('1');
});

test('a failed read of your hosts says so and leaves the badge, and disconnecting clears it', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST',
  };
  let down = false;
  const waiting = {
    id: 'run-1',
    name: 'Codex on my laptop',
    state: 'waiting-on-you',
    lifecycle: 'open',
    observedSince: '2026-11-24T09:00:00.000Z',
    stateSeq: 4,
    cloudSessionId: null,
    decision: null,
    notice: null,
  };
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (request.method() === 'GET') {
      if (down)
        return route.fulfill({ status: 401, headers: cors, json: { title: 'Unauthorized' } });
      return route.fulfill({
        headers: cors,
        json: { data: [waiting], meta: { nextCursor: null } },
      });
    }
    return route.fulfill({ headers: cors, json: { matched: 0 } });
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );
  claude.sessions = [running('session_01PortExt000', 'Port the extension')];

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();
  await expect.poll(async () => (await stored(worker)).badge).toBe('1');

  // The token is revoked: the wait is no longer counted as if known, and the popup says why.
  down = true;
  await popup.getByRole('button', { name: 'Check now' }).click();
  await expect(
    popup.getByText("Can't read the sessions on your hosts: 401 Unauthorized"),
  ).toBeVisible();
  expect((await stored(worker)).badge).toBe('');

  // Back up: counted again, the line gone, and the wait not told a second time.
  down = false;
  await popup.getByRole('button', { name: 'Check now' }).click();
  await expect.poll(async () => (await stored(worker)).badge).toBe('1');
  await expect(popup.getByText("Can't read the sessions on your hosts")).toHaveCount(0);

  // Disconnecting takes them off the badge at once, with claude.ai unreachable too.
  await context.route('https://claude.ai/v1/**', (route) =>
    route.fulfill({ status: 401, json: {} }),
  );
  await popup.getByRole('button', { name: 'Disconnect' }).click();
  await expect.poll(async () => (await stored(worker)).badge).toBe('');
});

test('carries a session’s chat to Oppenheimer and posts a reply typed there on claude.ai', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  // claude.ai's list answers `cse_` ids; the console and the API say `session_`.
  const CSE = 'cse_01ChatBridge00';
  const ID = 'session_01ChatBridge00';
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'POST',
  };
  const forwarded: Array<{ cloudSessionId: string; title?: string; events: { id: string }[] }> = [];
  let claimable = [
    {
      id: '0b8f0c2e-6b8c-4f1e-9c9e-2f0e6b0e8a11',
      cloudSessionId: ID,
      text: 'Also the signup page',
    },
  ];
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/cloud-events')) {
      forwarded.push(request.postDataJSON());
      return route.fulfill({ headers: cors, json: { sessionId: 'console-1', accepted: 2 } });
    }
    if (path.endsWith('/cloud-replies/claim')) {
      const replies = claimable;
      claimable = [];
      return route.fulfill({ headers: cors, json: { replies } });
    }
    return route.fulfill({ headers: cors, json: { matched: 0 } });
  });
  const posted: unknown[] = [];
  await context.route('https://claude.ai/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // The code-session routes take the `cse_` form.
    if (path === `/v1/code/sessions/${CSE}/teleport-events`) {
      return route.fulfill({
        json: {
          data: [
            {
              payload: {
                type: 'user',
                uuid: 'u1',
                message: { role: 'user', content: 'Fix login' },
              },
            },
            {
              payload: {
                type: 'assistant',
                uuid: 'a1',
                message: { role: 'assistant', content: [{ type: 'text', text: 'On it' }] },
              },
            },
          ],
        },
      });
    }
    if (path === `/v1/code/sessions/${CSE}/events` && request.method() === 'POST') {
      // As claude.ai does: a cookie-signed write is taken from its own pages only.
      if (request.headers().origin !== 'https://claude.ai')
        return route.fulfill({ status: 401, json: {} });
      posted.push(request.postDataJSON());
      return route.fulfill({ json: {} });
    }
    return route.fallback();
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );
  claude.sessions = [running(CSE, 'Fix login')];
  const page = await context.newPage();
  await page.goto('https://claude.ai/code');
  await expect.poll(async () => (await stored(worker)).status?.ok).toBe(true);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();

  // Breaks if the reply typed in the console is not posted as the person's
  // message from a claude.ai page (the worker's own request is refused), or
  // if a session listed as `cse_` is dropped and its conversation never leaves.
  await expect
    .poll(() => posted)
    .toEqual([
      {
        events: [
          {
            payload: {
              type: 'user',
              uuid: '0b8f0c2e-6b8c-4f1e-9c9e-2f0e6b0e8a11',
              parent_tool_use_id: null,
              message: { role: 'user', content: 'Also the signup page' },
            },
          },
        ],
      },
    ]);
  await expect.poll(() => forwarded.at(0)?.events.map((event) => event.id)).toEqual(['u1', 'a1']);
  expect(forwarded[0]).toMatchObject({ cloudSessionId: ID, title: 'Fix login' });
});

test('says in the popup when the token cannot carry the chat', async ({
  context,
  worker,
  extensionId,
}) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'POST',
  };
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (new URL(request.url()).pathname.endsWith('/cloud-replies/claim')) {
      // A token made before the chat needed `cloud-chat:write`.
      return route.fulfill({
        status: 403,
        headers: cors,
        json: { title: 'The credential lacks a required scope', code: 'TOKEN_005' },
      });
    }
    return route.fulfill({ headers: cors, json: { matched: 0 } });
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();
  // Breaks if the popup reads as a healthy connection while no chat goes and
  // no reply is posted.
  await expect(
    popup.getByText('The chat needs a token with sessions:write and cloud-chat:write'),
  ).toBeVisible({ timeout: 15_000 });
});

test('holds a reply claude.ai refused for its lease instead of posting it again at once', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  const ID = 'session_01RefusedPost00';
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'POST',
  };
  let claimable = [
    { id: '1c9f0c2e-6b8c-4f1e-9c9e-2f0e6b0e8a12', cloudSessionId: ID, text: 'go on' },
  ];
  const released: string[] = [];
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/cloud-replies/claim')) {
      const replies = claimable;
      claimable = [];
      return route.fulfill({ headers: cors, json: { replies } });
    }
    if (path.endsWith('/release')) released.push(path);
    return route.fulfill({ headers: cors, json: { matched: 0, sessionId: null, accepted: 0 } });
  });
  let posts = 0;
  await context.route('https://claude.ai/v1/**', (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      posts += 1;
      return route.fulfill({ status: 403, json: {} });
    }
    // The session's log reads, empty: the refused post is the only problem.
    if (new URL(request.url()).pathname.endsWith('/teleport-events')) {
      return route.fulfill({ json: { data: [] } });
    }
    return route.fallback();
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );
  claude.sessions = [running(ID, 'Refused')];
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();

  // Both routes were tried once; the reply was neither handed back nor posted again.
  await expect.poll(() => posts).toBe(2);
  await popup.waitForTimeout(2_000);
  expect(posts).toBe(2);
  expect(released).toEqual([]);
  // Breaks if claude.ai's refusal reads as a token problem, or not at all.
  await expect(
    popup.getByText(/The chats aren.t reaching Oppenheimer: claude\.ai refused a reply \(403\)/),
  ).toBeVisible();
});

test('says in the popup when claude.ai gives no session’s log', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'POST',
  };
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (new URL(request.url()).pathname.endsWith('/cloud-replies/claim')) {
      return route.fulfill({ headers: cors, json: { replies: [] } });
    }
    return route.fulfill({ headers: cors, json: { matched: 0 } });
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );
  // Every log route answers 404 (the fixture's fake claude.ai), the list still works.
  claude.sessions = [running('session_01NoLogRoute00', 'No log')];
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();
  // Breaks if a pass that read no log clears the warning, and the console's
  // copy goes stale behind a healthy-looking popup.
  await expect(popup.getByText(/claude\.ai gave no event log/)).toBeVisible({ timeout: 20_000 });
});

test('confirms a delivery again when its first confirmation does not get through', async ({
  context,
  claude,
  worker,
  extensionId,
}) => {
  const ID = 'session_01ConfirmAgain0';
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'POST',
  };
  let claimable = [
    { id: '2c9f0c2e-6b8c-4f1e-9c9e-2f0e6b0e8a13', cloudSessionId: ID, text: 'ship it' },
  ];
  const confirms: number[] = [];
  await context.route('http://localhost:3001/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/cloud-replies/claim')) {
      const replies = claimable;
      claimable = [];
      return route.fulfill({ headers: cors, json: { replies } });
    }
    if (path.endsWith('/delivered')) {
      // The first confirmation is lost to a failing API; the next one lands.
      const status = confirms.length === 0 ? 502 : 200;
      confirms.push(status);
      return route.fulfill({ status, headers: cors, json: { delivered: true } });
    }
    return route.fulfill({ headers: cors, json: { matched: 0, sessionId: null, accepted: 0 } });
  });
  await context.route('https://claude.ai/v1/**', (route) => {
    const request = route.request();
    if (request.method() === 'POST') return route.fulfill({ json: {} });
    if (new URL(request.url()).pathname.endsWith('/teleport-events')) {
      return route.fulfill({ json: { data: [] } });
    }
    return route.fallback();
  });
  await worker.evaluate(() =>
    chrome.storage.local.set({
      oppenheimer: { apiUrl: 'http://localhost:3001', token: 'oppenheimer_pat_test' },
    }),
  );
  claude.sessions = [running(ID, 'Confirm')];
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Check now' }).click();
  // Breaks if a lost confirmation lets the claim lapse and the Stop hook
  // deliver a reply claude.ai already took.
  await expect.poll(() => confirms, { timeout: 20_000 }).toEqual([502, 200]);
});
