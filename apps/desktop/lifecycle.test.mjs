import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import executablePath from 'electron';
import { _electron as electron } from 'playwright-core';
import { WebSocketServer } from 'ws';

async function desktop(t) {
  const home = await mkdtemp(join(tmpdir(), 'opp-'));
  await mkdir(join(home, 'run'));
  const consoleServer = createServer((req, res) => {
    if (req.url !== '/slow') res.end('<title>Console</title>');
  });
  const runner = createServer();
  let app;
  t.after(async () => {
    await app?.close();
    runner.close();
    consoleServer.close();
    await rm(home, { recursive: true, force: true });
  });
  await once(consoleServer.listen(0, '127.0.0.1'), 'listening');
  await once(runner.listen(join(home, 'run', 'runner.sock')), 'listening');
  app = await electron.launch({
    executablePath,
    args: [fileURLToPath(new URL('.', import.meta.url)), '--no-sandbox', `--user-data-dir=${home}`],
    env: {
      ...process.env,
      OPPENHEIMER_BENCH: '',
      OPPENHEIMER_NO_BRIDGE: '',
      RUNNER_HOME: home,
      OPPENHEIMER_CONSOLE_URL: `http://127.0.0.1:${consoleServer.address().port}`,
    },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState();
  return { app, page, runner, consoleServer };
}

test('reloading cancels an unfinished terminal connection', { timeout: 10000 }, async (t) => {
  const { page, runner } = await desktop(t);
  const upgrade = once(runner, 'upgrade');
  await page.evaluate(() => {
    void window.oppenheimerDesktop.attach('local', 0, 80, 24).catch(() => {});
  });
  const [, socket] = await upgrade;
  socket.resume();
  const disconnected = once(socket, 'end', { signal: AbortSignal.timeout(2500) });
  await page.reload();
  await disconnected;
  socket.end();
});

test('a broken runner reply falls back and the next lookup still works', async (t) => {
  const { page, runner } = await desktop(t);
  runner.once('request', (_, res) => res.end('{'));
  const lookup = () => page.evaluate(() => window.oppenheimerDesktop.hasSession('local'));
  assert.equal(await lookup(), false);
  runner.once('request', (_, res) => {
    res.write('{', () => res.destroy());
  });
  assert.equal(await lookup(), false);
  runner.once('request', (_, res) => res.end('{"id":"local"}'));
  assert.equal(await lookup(), true);
});

async function pausedTerminal(t) {
  const { page, runner } = await desktop(t);
  const sockets = new WebSocketServer({ server: runner });
  t.after(() => sockets.close());
  const connection = once(sockets, 'connection');
  const handle = await page.evaluate(() => window.oppenheimerDesktop.attach('local', 0, 80, 24));
  const [socket] = await connection;
  const message = once(socket, 'message');
  await page.evaluate((id) => {
    history.pushState({}, '', '/sessions/local');
    window.oppenheimerDesktop.write(id, 'hello');
  }, handle);
  const [data] = await message;
  assert.equal(data.toString(), 'hello');

  // Withhold credit until the socket pauses.
  await page.evaluate((id) => {
    window.oppenheimerDesktop.onData(id, (chunk) => {
      document.title = String(chunk.byteLength);
    });
  }, handle);
  const size = 1024 * 1024 + 1;
  socket.send(Buffer.alloc(size));
  await page.waitForFunction((bytes) => document.title === String(bytes), size);
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(2500) });
  return { page, handle, closed };
}

test('a live terminal survives in-page navigation and disconnects on reload even when paused', async (t) => {
  const { page, closed } = await pausedTerminal(t);
  await page.reload();
  await closed;
});

test('closing a paused terminal completes the handshake without more credit', async (t) => {
  const { page, handle, closed } = await pausedTerminal(t);
  await page.evaluate((id) => window.oppenheimerDesktop.close(id), handle);
  const [code] = await closed;
  assert.equal(code, 1005);
});

test('losing the renderer releases the terminal without waiting for a reload', async (t) => {
  const { app, page, runner } = await desktop(t);
  const sockets = new WebSocketServer({ server: runner });
  t.after(() => sockets.close());
  const connection = once(sockets, 'connection');
  await page.evaluate(() => window.oppenheimerDesktop.attach('local', 0, 80, 24));
  const [socket] = await connection;
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(2500) });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer();
  });
  await closed;
});

test('canceling a navigation keeps the current terminal usable', async (t) => {
  const { app, page, runner, consoleServer } = await desktop(t);
  const sockets = new WebSocketServer({ server: runner });
  t.after(() => sockets.close());
  const connection = once(sockets, 'connection');
  const handle = await page.evaluate(() => window.oppenheimerDesktop.attach('local', 0, 80, 24));
  const [socket] = await connection;
  const slow = new Promise((resolve) => {
    consoleServer.on('request', (req) => {
      if (req.url === '/slow') resolve();
    });
  });
  const navigation = assert.rejects(page.goto(new URL('/slow', page.url()).href), /ERR_ABORTED/);
  await slow;
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.stop();
  });
  await navigation;
  const message = once(socket, 'message', { signal: AbortSignal.timeout(2500) });
  await page.evaluate((id) => window.oppenheimerDesktop.write(id, 'still here'), handle);
  const [data] = await message;
  assert.equal(data.toString(), 'still here');
});

test('New Console Window opens another independent view of the same console', async (t) => {
  const { app, page } = await desktop(t);
  const opened = app.waitForEvent('window');
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu().getMenuItemById('new-console').click();
  });
  const second = await opened;
  await second.waitForURL(page.url());
  await second.close();
  assert.equal(await page.title(), 'Console');
});

test('a page previewed inside the console cannot read the clipboard, and the console can', async (t) => {
  const { app, page } = await desktop(t);
  const preview = createServer((_, res) => res.end('<button>Read</button>'));
  t.after(() => preview.close());
  await once(preview.listen(0, '127.0.0.1'), 'listening');
  await app.evaluate(({ clipboard }) => clipboard.writeText('a password'));

  // The frame session-browser-frame.tsx draws, with what it delegates.
  await page.evaluate((src) => {
    const frame = document.createElement('iframe');
    frame.allow = 'clipboard-read; clipboard-write; fullscreen';
    frame.src = src;
    document.body.append(frame);
  }, `http://127.0.0.1:${preview.address().port}/`);
  const frame = await (await page.waitForSelector('iframe')).contentFrame();
  await frame.click('button');
  const read = () => navigator.clipboard.readText().catch((error) => error.name);
  assert.equal(await frame.evaluate(read), 'NotAllowedError');

  await page.evaluate(() => window.focus());
  assert.equal(await page.evaluate(read), 'a password');
});

/** Main's shell, so no browser opens: the test is the browser, and comes back to the app's port. */
async function pressProvider(app, page, path) {
  await app.evaluate(({ shell }) => {
    globalThis.opened = undefined;
    shell.openExternal = async (url) => {
      globalThis.opened = url;
    };
  });
  await page.goto(new URL(path, page.url()).href);
  await page.evaluate(() => {
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth';
  });
  const opened = new URL(
    await app.evaluate(async () => {
      while (!globalThis.opened) await new Promise((resolve) => setTimeout(resolve, 10));
      return globalThis.opened;
    }),
  );
  const { port, state } = Object.fromEntries(opened.searchParams);
  const back = new URLSearchParams({ code: 'the-code', state });
  return {
    opened,
    comeBack: () => fetch(`http://127.0.0.1:${port}/?${back}`, { redirect: 'manual' }),
  };
}

test('a provider button signs in through the browser and the window finishes it', async (t) => {
  const { app, page } = await desktop(t);
  const { origin } = new URL(page.url());
  const { opened, comeBack } = await pressProvider(app, page, '/login');
  assert.equal(opened.origin + opened.pathname, `${origin}/desktop-sign-in`);
  assert.equal(opened.searchParams.get('intent'), 'sign-in');
  // The window kept its form, with the buttons to try again.
  assert.equal(page.url(), `${origin}/login`);

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
  const finish = page.waitForURL(/\/desktop-sign-in\/finish#code=the-code/);
  await comeBack();
  await finish;
  // The secret is where the page reads it, and nowhere in the address.
  assert.match(
    await page.evaluate(() => document.cookie),
    /^oppenheimer-desktop-sign-in=[\w-]{43}$/,
  );
  const visible = ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible();
  assert.equal(await app.evaluate(visible), true);
});

test('Create account in a window closed since still finishes, in a new one', async (t) => {
  const { app, page } = await desktop(t);
  const another = app.waitForEvent('window');
  await app.evaluate(({ Menu }) => {
    Menu.getApplicationMenu().getMenuItemById('new-console').click();
  });
  await another;
  const { opened, comeBack } = await pressProvider(app, page, '/register');
  assert.equal(opened.searchParams.get('intent'), 'sign-up');
  await page.close();
  const reopened = app.waitForEvent('window');
  await comeBack();
  await (await reopened).waitForURL(/\/desktop-sign-in\/finish#code=the-code/);
});

test('a browser that does not open is said, and the window keeps its form', async (t) => {
  const { app, page } = await desktop(t);
  await app.evaluate(({ dialog, shell }) => {
    shell.openExternal = () => Promise.reject(new Error('no browser'));
    dialog.showMessageBox = async (_window, { message }) => {
      globalThis.said = message;
      return { response: 0 };
    };
  });
  await page.goto(new URL('/login', page.url()).href);
  await page.evaluate(() => {
    location.href = 'https://github.com/login/oauth/authorize';
  });
  const said = await app.evaluate(async () => {
    while (!globalThis.said) await new Promise((resolve) => setTimeout(resolve, 10));
    return globalThis.said;
  });
  assert.ok(said);
  assert.equal(new URL(page.url()).pathname, '/login');
});

test('Retry after the console dropped the finish page opens that page again', async (t) => {
  const { app, page, consoleServer } = await desktop(t);
  const [answer] = consoleServer.listeners('request');
  let down = true;
  consoleServer.removeAllListeners('request');
  consoleServer.on('request', (req, res) => {
    if (down && req.url === '/desktop-sign-in/finish') req.socket.destroy();
    else answer(req, res);
  });
  await app.evaluate(({ dialog }) => {
    const asked = new Promise((resolve) => {
      dialog.showMessageBox = () => new Promise((retry) => resolve(() => retry({ response: 0 })));
    });
    globalThis.asked = asked;
  });
  const { comeBack } = await pressProvider(app, page, '/login');
  await comeBack();
  // Chromium tries a dropped request again by itself, so it stays down until the app asks.
  await app.evaluate(() => globalThis.asked.then(() => undefined));
  down = false;
  const reopened = app.waitForEvent('window');
  await app.evaluate(async () => (await globalThis.asked)());
  await (await reopened).waitForURL(/\/desktop-sign-in\/finish#code=the-code/);
});
