// Google and GitHub sign-in, in the system browser: Google refuses to sign
// anyone in inside an app's own window. The browser comes back to a port this
// app listens on (RFC 8252), which needs no URL scheme registered, as an
// AppImage cannot, with a code that only the secret kept here can exchange.
const { createHash, randomBytes } = require('node:crypto');
const http = require('node:http');

const MINUTE = 60_000;
/** Longer than the ten minutes the API gives a round trip to a provider. */
const PATIENCE = 15 * MINUTE;

const secret = () => randomBytes(32).toString('base64url');

/**
 * Hands the secret to the page that exchanges the code, as a cookie only this
 * app can put in its own window. In the address, a link could carry someone
 * else's code and secret, and sign whoever opens it in to that account. The page
 * reads it by this name (`apps/web/src/auth/lib/desktop-sign-in.ts`).
 */
function verifierCookie(verifier, consoleUrl) {
  const secure = new URL(consoleUrl).protocol === 'https:';
  return {
    url: consoleUrl,
    name: `${secure ? '__Host-' : ''}oppenheimer-desktop-sign-in`,
    value: verifier,
    path: '/',
    secure,
    sameSite: 'strict',
    expirationDate: (Date.now() + MINUTE) / 1000,
  };
}

/**
 * One sign-in at a time: starting another gives up on the last, so the buttons
 * are the way to try again after a tab was closed or a provider said no.
 */
function createBrowserSignIn({ consoleUrl, openExternal, keepVerifier }) {
  let waiting;

  /**
   * Opens the browser, for `intent`, and calls `onCode` with the address that
   * finishes the sign-in in a window of the app, if one comes back. Rejects when
   * there is no port to listen on or no browser to open.
   */
  async function start(intent, onCode) {
    waiting?.close();
    const verifier = secret();
    const state = secret();

    const server = http.createServer(async (req, res) => {
      const params = URL.parse(req.url, 'http://127.0.0.1')?.searchParams;
      const code = params?.get('code');
      // Any page or program on this computer can knock: only the browser tab
      // opened below knows `state`, and a wrong one does not end the wait.
      if (req.method !== 'GET' || !code || params.get('state') !== state) {
        res.writeHead(404, { connection: 'close' }).end();
        return;
      }
      res.writeHead(302, {
        location: new URL('/desktop-sign-in?sent=1', consoleUrl).href,
        'cache-control': 'no-store',
        connection: 'close',
      });
      res.end();
      server.close();
      const finish = new URL('/desktop-sign-in/finish', consoleUrl);
      finish.hash = new URLSearchParams({ code, intent: params.get('intent') ?? '' }).toString();
      // Without it the page refuses the code and says so, with the buttons to try again.
      await keepVerifier(verifierCookie(verifier, consoleUrl)).catch(() => {});
      onCode(finish.href);
    });
    const expiry = setTimeout(() => server.close(), PATIENCE);
    server.once('close', () => clearTimeout(expiry));
    waiting = server;

    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      const page = new URL('/desktop-sign-in', consoleUrl);
      page.search = new URLSearchParams({
        challenge: createHash('sha256').update(verifier).digest('base64url'),
        state,
        port: String(server.address().port),
        intent,
      }).toString();
      await openExternal(page.href);
    } catch (error) {
      clearTimeout(expiry);
      server.close();
      throw error;
    }
  }

  return { start };
}

module.exports = { createBrowserSignIn };
