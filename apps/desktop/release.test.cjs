const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');
const release = require('./release.cjs');
const { startUpdates } = require('./src/updates.cjs');

const KEY = `${'A'.repeat(43)}=`;
const BUILD = {
  APPLE_KEYCHAIN_PROFILE: 'test',
  DESKTOP_VERSION: '1.2.0',
  RELEASE_BASE_URL: 'https://console.example/releases',
  RELEASE_PUBLIC_KEYS: KEY,
  OPPENHEIMER_CONSOLE_URL: '',
};

function configure(changes = {}) {
  const original = process.env;
  process.env = { ...original, ...BUILD, ...changes };
  try {
    return release();
  } finally {
    process.env = original;
  }
}

test('a release package pins its console, its feed and the keys it trusts, and requires signing', () => {
  const config = configure();
  assert.equal(config.forceCodeSigning, true);
  assert.equal(config.mac.notarize, true);
  if (process.platform !== 'darwin') {
    assert.throws(() => config.afterSign({ electronPlatformName: 'darwin' }), /on a Mac/);
  }
  assert.deepEqual(config.extraMetadata, {
    version: '1.2.0',
    release: {
      consoleUrl: 'https://console.example/',
      feed: { url: 'https://console.example/releases/desktop', channel: 'stable', keys: [KEY] },
    },
  });
  const elsewhere = configure({ OPPENHEIMER_CONSOLE_URL: 'https://app.example' });
  assert.equal(elsewhere.extraMetadata.release.consoleUrl, 'https://app.example/');
});

test('a pre-release version is a beta', () => {
  const { extraMetadata } = configure({ DESKTOP_VERSION: '1.2.0-beta.1' });
  assert.equal(extraMetadata.release.feed.channel, 'beta');
});

test('a release is not built without a version, a trusted key or secure addresses', () => {
  assert.throws(() => configure({ DESKTOP_VERSION: '' }), /DESKTOP_VERSION/);
  assert.throws(() => configure({ RELEASE_PUBLIC_KEYS: '' }), /refuses every update/);
  assert.throws(() => configure({ RELEASE_PUBLIC_KEYS: `${KEY} nonsense` }), /RELEASE_PUBLIC_KEYS/);
  for (const url of ['http://a.example', 'https://user@a.example', 'https://a.example/?test=1']) {
    assert.throws(() => configure({ RELEASE_BASE_URL: url }), /RELEASE_BASE_URL/);
    assert.throws(() => configure({ OPPENHEIMER_CONSOLE_URL: url }), /OPPENHEIMER_CONSOLE_URL/);
  }
  assert.throws(() => configure({ RELEASE_BASE_URL: '' }), /RELEASE_BASE_URL/);
});

test('offline update checks are nonfatal and only an explicit restart installs', async (t) => {
  const updater = Object.assign(new EventEmitter(), { setFeedURL() {} });
  let checks = 0,
    installs = 0,
    response = 1;
  updater.checkForUpdates = async () => {
    checks++;
    throw new Error('offline');
  };
  updater.quitAndInstall = () => {
    installs++;
  };
  const timer = startUpdates(
    updater,
    { showMessageBox: async () => ({ response }) },
    require('../../packages/translations/en/desktop.json'),
  );
  t.after(() => clearInterval(timer));
  assert.equal(checks, 1);
  assert.equal(updater.autoInstallOnAppQuit, false);
  updater.emit('update-downloaded', { version: '1.2.3' });
  await nextTurn();
  assert.equal(installs, 0);
  response = 0;
  updater.emit('update-downloaded', { version: '1.2.3' });
  await nextTurn();
  assert.equal(installs, 1);
});

test('losing connectivity during an automatic download does not cause an unhandled rejection', async (t) => {
  const updater = Object.assign(new EventEmitter(), { setFeedURL() {} });
  updater.checkForUpdates = async () => ({
    downloadPromise: Promise.reject(new Error('interrupted')),
  });
  const timer = startUpdates(updater);
  t.after(() => clearInterval(timer));
  await nextTurn();
});
