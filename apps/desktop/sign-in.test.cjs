const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { Server } = require('node:http');
const test = require('node:test');
const { createBrowserSignIn } = require('./src/sign-in.cjs');

const consoleUrl = 'https://console.example';

/** A sign-in begun: what the browser was opened with, and what the app is told. */
async function begin(t) {
  const opened = [];
  const finished = [];
  const kept = [];
  const signIn = createBrowserSignIn({
    consoleUrl,
    openExternal: async (url) => void opened.push(new URL(url)),
    keepVerifier: async (cookie) => void kept.push(cookie),
  });
  const start = async () => {
    await signIn.start('sign-in', (url) => finished.push(new URL(url)));
    const { searchParams } = opened.at(-1);
    const request = Object.fromEntries(searchParams);
    const knock = (params) =>
      fetch(`http://127.0.0.1:${request.port}/?${new URLSearchParams(params)}`, {
        redirect: 'manual',
      });
    // Answers, so its server closes before the test ends.
    t.after(() => knock({ code: 'end', state: request.state }).catch(() => {}));
    return { request, knock };
  };
  return { opened, finished, kept, start };
}

test('the browser’s code comes back to the app with the secret it was asked for with', async (t) => {
  const { opened, finished, kept, start } = await begin(t);
  const { request, knock } = await start();
  assert.equal(request.intent, 'sign-in');
  assert.equal(opened[0].origin + opened[0].pathname, `${consoleUrl}/desktop-sign-in`);

  const answer = await knock({ code: 'the-code', state: request.state, intent: 'sign-up' });
  assert.equal(answer.status, 302);
  assert.equal(answer.headers.get('location'), `${consoleUrl}/desktop-sign-in?sent=1`);

  const [finish] = finished;
  assert.equal(finish.origin + finish.pathname, `${consoleUrl}/desktop-sign-in/finish`);
  // In the fragment, which reaches no server and no access log.
  assert.equal(finish.search, '');
  const handed = new URLSearchParams(finish.hash.slice(1));
  assert.equal(handed.get('code'), 'the-code');
  assert.equal(handed.get('intent'), 'sign-up');
  // Breaks when the secret is in the address: a link could then sign whoever
  // opens it in to the account of the one who made it.
  assert.equal(handed.has('verifier'), false);
  const [cookie] = kept;
  const digest = createHash('sha256').update(cookie.value).digest('base64url');
  assert.equal(digest, request.challenge);
  assert.equal(cookie.name, '__Host-oppenheimer-desktop-sign-in');
  assert.deepEqual([cookie.url, cookie.secure, cookie.sameSite], [consoleUrl, true, 'strict']);
  // Chromium refuses a `__Host-` cookie on any other path.
  assert.equal(cookie.path, '/');
  const secondsLeft = cookie.expirationDate - Date.now() / 1000;
  assert.ok(secondsLeft > 50 && secondsLeft <= 60, `kept for ${secondsLeft} seconds`);
});

test('a knock without the state is turned away, and the real one still lands', async (t) => {
  const { finished, start } = await begin(t);
  const { request, knock } = await start();
  for (const params of [{ code: 'x' }, { code: 'x', state: 'guess' }, { state: request.state }]) {
    assert.equal((await knock(params)).status, 404);
  }
  // An address that does not parse, which would otherwise end the app.
  assert.equal((await fetch(`http://127.0.0.1:${request.port}//`)).status, 404);
  assert.equal(finished.length, 0);
  assert.equal((await knock({ code: 'x', state: request.state })).status, 302);
  assert.equal(finished.length, 1);
});

test('one code is taken, and the port closes behind it', async (t) => {
  const { finished, start } = await begin(t);
  const { request, knock } = await start();
  await knock({ code: 'first', state: request.state });
  await assert.rejects(knock({ code: 'second', state: request.state }));
  assert.equal(finished.length, 1);
});

test('choosing a provider again starts over, and the earlier tab no longer counts', async (t) => {
  const { finished, start } = await begin(t);
  const first = await start();
  const second = await start();
  assert.notEqual(first.request.challenge, second.request.challenge);
  await assert.rejects(first.knock({ code: 'x', state: first.request.state }));
  assert.equal((await second.knock({ code: 'x', state: second.request.state })).status, 302);
  assert.equal(finished.length, 1);
});

test('the app outwaits the provider, then stops listening', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listen = t.mock.method(Server.prototype, 'listen');
  const { finished, start } = await begin(t);
  const { request, knock } = await start();
  // This computer alone: on every address, the whole network could knock.
  assert.equal(listen.mock.calls[0].arguments[1], '127.0.0.1');
  t.mock.timers.tick(14 * 60_000);
  assert.equal((await knock({ state: 'guess' })).status, 404);
  t.mock.timers.tick(60_000);
  await assert.rejects(knock({ code: 'x', state: request.state }));
  assert.equal(finished.length, 0);
});

test('a window that refuses the secret still gets the page that says so', async () => {
  const finished = [];
  let request;
  const signIn = createBrowserSignIn({
    consoleUrl,
    keepVerifier: () => Promise.reject(new Error('refused')),
    openExternal: async (url) => {
      request = Object.fromEntries(new URL(url).searchParams);
    },
  });
  await signIn.start('sign-in', (url) => finished.push(url));
  await fetch(
    `http://127.0.0.1:${request.port}/?${new URLSearchParams({ code: 'x', state: request.state })}`,
    { redirect: 'manual' },
  );
  assert.equal(finished.length, 1);
});

test('a browser that does not open is reported, and nothing is left listening', async () => {
  let port;
  const signIn = createBrowserSignIn({
    consoleUrl,
    keepVerifier: async () => {},
    openExternal: async (url) => {
      port = new URL(url).searchParams.get('port');
      throw new Error('no browser');
    },
  });
  await assert.rejects(
    signIn.start('sign-in', () => {}),
    /no browser/,
  );
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
});
