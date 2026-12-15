const assert = require('node:assert/strict');
const test = require('node:test');
const { destination } = require('./src/navigation.cjs');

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
