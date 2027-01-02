// Oppenheimer desktop: the hosted console in a window, plus one bridge
// to the runner on this machine (its 0600 Unix socket), so a session whose host
// is this machine is attached with no network in between. Google and GitHub sign
// in through the system browser (`sign-in.cjs`).
const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  Menu,
  dialog,
  nativeTheme,
  net,
  session,
} = require('electron');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { destination, isPermitted, isProviderLogin } = require('./navigation.cjs');
const { createBrowserSignIn } = require('./sign-in.cjs');

// Written into the package by release.cjs; a local build has none of it.
const release = app.isPackaged ? require('../package.json').release : undefined;
const CONSOLE_URL =
  release?.consoleUrl || (process.env.OPPENHEIMER_CONSOLE_URL ?? 'http://localhost:3000');
const origin = new URL(CONSOLE_URL).origin;
if (destination(CONSOLE_URL, origin) !== 'console') {
  throw new Error('OPPENHEIMER_CONSOLE_URL must be an HTTP or HTTPS address');
}
const RUNNER_HOME = process.env.RUNNER_HOME || path.join(os.homedir(), '.oppenheimer');
const SOCKET = path.join(RUNNER_HOME, 'run', 'runner.sock');

function runnerGet(route) {
  return new Promise((resolve, reject) => {
    const req = http.get({ socketPath: SOCKET, path: route, timeout: 2000 }, (res) => {
      res.on('error', reject);
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(String(res.statusCode)));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve(body));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}

// handle -> { ws, owner, inflight, paused }. An attachment belongs to the page
// that opened it, and only that page may drive it.
const attachments = new Map();
let nextHandle = 1;

// The credit window, as on the relay (01, "Flow control"): past HIGH bytes the
// page has not drained, stop reading the socket, which stalls the runner's
// write and its PTY read and leaves the backlog in tmux; read again below LOW.
const HIGH = 1024 * 1024;
const LOW = 256 * 1024;

function watch(contents) {
  const owner = contents.id;
  // A reload can leave a handshake in progress or a socket paused for credit.
  // Neither can rely on the departing page to finish closing it.
  function disconnect() {
    for (const [handle, a] of attachments) {
      if (a.owner !== owner) continue;
      attachments.delete(handle);
      a.ws.terminate();
    }
  }
  // A canceled navigation leaves the current document and its terminals alive.
  contents.on('did-navigate', disconnect);
  contents.on('render-process-gone', disconnect);
  contents.once('destroyed', disconnect);
}

function isConsole(event) {
  const frame = event.senderFrame;
  return frame && frame === event.sender.mainFrame && destination(frame.url, origin) === 'console';
}

function owned(event, handle) {
  const a = attachments.get(handle);
  return a && a.owner === event.sender.id && isConsole(event) && a.ws.readyState === WebSocket.OPEN
    ? a
    : undefined;
}

ipcMain.handle('local:has-session', async (event, id) => {
  if (!isConsole(event)) return false;
  try {
    const s = JSON.parse(await runnerGet(`/v1/sessions/${encodeURIComponent(id)}`));
    return Boolean(s && s.id === id);
  } catch {
    return false;
  }
});

ipcMain.handle('local:attach', (event, id, window, cols, rows) => {
  if (!isConsole(event)) throw new Error('Expected the console window');
  const handle = nextHandle++;
  const sender = event.sender;
  const url = `ws+unix://${SOCKET}:/v1/sessions/${encodeURIComponent(id)}/attach?window=${window}&cols=${cols}&rows=${rows}`;
  return new Promise((resolve, reject) => {
    // A dial that never opens or fails would leave the page waiting forever.
    const ws = new WebSocket(url, { perMessageDeflate: false, handshakeTimeout: 5000 });
    ws.binaryType = 'nodebuffer';
    const a = { ws, owner: sender.id, inflight: 0, paused: false };
    attachments.set(handle, a);
    let open = false;
    ws.on('open', () => {
      open = true;
      resolve(handle);
    });
    ws.on('message', (data, isBinary) => {
      if (!isBinary || ws.readyState !== WebSocket.OPEN || sender.isDestroyed()) return;
      a.inflight += data.length;
      if (!a.paused && a.inflight > HIGH) {
        a.paused = true;
        ws.pause();
      }
      sender.send('local:data', handle, data);
    });
    ws.on('close', () => {
      const active = attachments.delete(handle);
      if (!open) reject(new Error('Runner disconnected during attach'));
      else if (active && !sender.isDestroyed()) sender.send('local:close', handle);
    });
    ws.on('error', (err) => {
      if (!open) reject(err);
    });
  });
});

ipcMain.on('local:credit', (event, handle, bytes) => {
  const a = owned(event, handle);
  if (!a) return;
  a.inflight = Math.max(0, a.inflight - bytes);
  if (a.paused && a.inflight < LOW) {
    a.paused = false;
    a.ws.resume();
  }
});
ipcMain.on('local:write', (event, handle, data) =>
  owned(event, handle)?.ws.send(Buffer.from(data, 'utf8'), { binary: true }),
);
ipcMain.on('local:resize', (event, handle, cols, rows) =>
  owned(event, handle)?.ws.send(JSON.stringify({ type: 'resize', cols, rows })),
);
ipcMain.on('local:close', (event, handle) => {
  const a = owned(event, handle);
  if (!a) return;
  a.ws.close();
  // A disposed terminal sends no more credit, but we still need the close reply.
  if (a.paused) a.ws.resume();
});

// Only the benchmark harness injects a script and collects console output.
function wireBench(win, script) {
  const fs = require('node:fs');
  win.webContents.on('did-finish-load', () => {
    console.log(`LOADED ${Math.round(performance.now())} ms ${win.webContents.getURL()}`);
    win.webContents.executeJavaScript(fs.readFileSync(script, 'utf8'));
  });
  win.webContents.on('console-message', (event, _level, legacyMessage) => {
    const message = event.message ?? legacyMessage;
    if (typeof message === 'string' && message.startsWith('BENCH ')) console.log(message);
  });
}

const browserSignIn = createBrowserSignIn({
  consoleUrl: origin,
  openExternal: (url) => shell.openExternal(url),
  keepVerifier: (cookie) => session.defaultSession.cookies.set(cookie),
});

/** Signs `win` in from the system browser. Until it lands, the window stays on its form. */
async function signInFromBrowser(win) {
  // Create account stays one in the browser, or the provider is asked twice.
  const { pathname } = new URL(win.webContents.getURL());
  const intent = pathname === '/register' ? 'sign-up' : 'sign-in';
  try {
    await browserSignIn.start(intent, (finishUrl) => {
      // Closed while the person was in the browser: their sign-in still needs a window.
      const target = win.isDestroyed() ? createWindow(finishUrl) : win;
      if (target === win) load(win, finishUrl);
      if (target.isMinimized()) target.restore();
      target.show();
      app.focus({ steal: true });
    });
  } catch {
    if (win.isDestroyed()) return;
    await dialog.showMessageBox(win, {
      type: 'warning',
      message: copy.browserFailed,
      detail: copy.browserFailedDetail,
      buttons: [copy.close],
    });
  }
}

function load(win, url) {
  win.loadURL(url).catch(async (err) => {
    if (win.isDestroyed() || err.code === 'ERR_ABORTED') return;
    win.show();
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: copy.offline,
      detail: origin,
      buttons: [copy.retry, copy.close],
      cancelId: 1,
    });
    if (win.isDestroyed()) return;
    if (response === 0) createWindow(url);
    win.close();
  });
}

let copy;
function createWindow(url = CONSOLE_URL) {
  const win = new BrowserWindow({
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111216' : '#f5f5f6',
    minWidth: 720,
    minHeight: 480,
    width: 1440,
    height: 900,
    title: 'Oppenheimer',
    webPreferences: {
      // OPPENHEIMER_NO_BRIDGE=1 is the console as a browser sees it (the relay), for comparison.
      preload:
        process.platform === 'win32' || process.env.OPPENHEIMER_NO_BRIDGE
          ? undefined
          : path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  watch(win.webContents);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (destination(url, origin) !== 'block') void shell.openExternal(url);
    return { action: 'deny' };
  });
  function navigate(event) {
    const target = destination(event.url, origin);
    if (target === 'console') return;
    event.preventDefault();
    if (target !== 'browser') return;
    if (isProviderLogin(win.webContents.getURL(), event.url)) {
      void signInFromBrowser(win);
      return;
    }
    void shell.openExternal(event.url);
  }
  win.webContents.on('will-navigate', navigate);
  win.webContents.on('will-redirect', (event) => {
    if (event.isMainFrame) navigate(event);
  });
  if (!app.isPackaged && process.env.OPPENHEIMER_BENCH)
    wireBench(win, process.env.OPPENHEIMER_BENCH);
  load(win, url);
  return win;
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer, details) =>
    answer(isPermitted(permission, details, origin)),
  );
  session.defaultSession.setPermissionCheckHandler((_contents, permission, _origin, details) =>
    isPermitted(permission, details, origin),
  );
  const locale = app.getLocale().split('-')[0] === 'es' ? 'es' : 'en';
  const catalogs = app.isPackaged
    ? path.join(process.resourcesPath, 'translations')
    : path.join(__dirname, '../../../packages/translations');
  copy = require(path.join(catalogs, locale, 'desktop.json'));
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' }] : []),
      {
        label: copy.file,
        submenu: [
          {
            id: 'new-console',
            label: copy.newWindow,
            accelerator: 'CmdOrCtrl+Shift+N',
            click: () => createWindow(),
          },
          { role: 'close' },
          ...(!mac ? [{ role: 'quit' }] : []),
        ],
      },
      { role: 'editMenu' },
      {
        label: copy.view,
        submenu: [
          { role: 'reload' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ]),
  );
  createWindow();
  if (release) {
    require('./updates.cjs').startUpdates(require('electron-updater').autoUpdater, dialog, copy, {
      ...release.feed,
      platform: process.platform,
      arch: process.arch,
      // Chromium's, so a check goes through the system's proxy as the window does.
      fetch: (url, init) => net.fetch(url, init),
    });
  }
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
