const assert = require('node:assert/strict');
const test = require('node:test');
const { destination, isPermitted, isProviderLogin } = require('./src/navigation.cjs');

const origin = 'http://localhost:3000';

test('only the configured console origin stays in the app', () => {
  assert.equal(destination(`${origin}/sessions/one`, origin), 'console');
  assert.equal(destination('http://localhost:3001', origin), 'browser');
  assert.equal(destination('https://github.com', origin), 'browser');
});

test('invalid links and non-web protocols stay out of both windows', () => {
  for (const url of ['invalid', 'file:///tmp/test', 'about:blank', 'custom:open']) {
    assert.equal(destination(url, origin), 'block');
  }
});

test('provider redirects explain desktop sign-in without intercepting project links', () => {
  assert.equal(
    isProviderLogin(`${origin}/login?next=1`, 'https://accounts.google.com/o/oauth2/v2/auth'),
    true,
  );
  assert.equal(
    isProviderLogin(
      `${origin}/register`,
      'https://github.com/login/oauth/authorize?client_id=demo',
    ),
    true,
  );
  assert.equal(isProviderLogin(`${origin}/login`, 'https://github.com/org/repo'), false);
  assert.equal(isProviderLogin(`${origin}/settings`, 'https://accounts.google.com/'), false);
});

test('only the console’s own page gets the microphone, the clipboard and the rest', () => {
  const consolePage = { isMainFrame: true, requestingUrl: `${origin}/sessions/one` };
  const preview = { isMainFrame: false, requestingUrl: 'https://preview.example/' };
  for (const permission of ['media', 'clipboard-read', 'notifications']) {
    assert.equal(isPermitted(permission, consolePage, origin), true);
    assert.equal(isPermitted(permission, preview, origin), false);
    assert.equal(isPermitted(permission, { ...consolePage, isMainFrame: false }, origin), false);
  }
  assert.equal(isPermitted('clipboard-sanitized-write', preview, origin), true);
  // A service worker has no page to name.
  assert.equal(isPermitted('media', { isMainFrame: false }, origin), false);
});
