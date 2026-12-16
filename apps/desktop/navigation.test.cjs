const assert = require('node:assert/strict');
const test = require('node:test');
const { destination, isProviderLogin } = require('./src/navigation.cjs');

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
