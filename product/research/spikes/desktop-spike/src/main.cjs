// Oppenheimer desktop, spike: the hosted console in a window, plus one bridge
// to the runner on this machine (its 0600 Unix socket), so a session whose host
// is this machine is attached with no network in between.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const CONSOLE_URL = process.env.OPPENHEIMER_CONSOLE_URL ?? 'http://localhost:3000';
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
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) disconnect();
  });
  contents.on('render-process-gone', disconnect);
  contents.once('destroyed', disconnect);
}

function owned(event, handle) {
  const a = attachments.get(handle);
  return a && a.owner === event.sender.id && a.ws.readyState === WebSocket.OPEN ? a : undefined;
}

ipcMain.handle('local:has-session', async (_e, id) => {
  try {
    const s = JSON.parse(await runnerGet(`/v1/sessions/${encodeURIComponent(id)}`));
    return Boolean(s && s.id === id);
  } catch {
    return false;
  }
});

ipcMain.handle('local:attach', (event, id, window, cols, rows) => {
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

// The Tauri comparison's bench (`../desktop-tauri/bench/run.mjs`), wired only
// when it runs: print when the console has loaded, run the bench script in
// it, and print what it reports. The harness ends the process.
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

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    title: 'Oppenheimer',
    webPreferences: {
      // OPPENHEIMER_NO_BRIDGE=1 is the console as a browser sees it (the relay), for comparison.
      preload: process.env.OPPENHEIMER_NO_BRIDGE ? undefined : path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  watch(win.webContents);
  const origin = new URL(CONSOLE_URL).origin;
  // The window is the console and nothing else; every other link opens in the
  // system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== origin) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  if (process.env.OPPENHEIMER_BENCH) wireBench(win, process.env.OPPENHEIMER_BENCH);
  win.loadURL(CONSOLE_URL);
  return win;
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
