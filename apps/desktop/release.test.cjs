const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');
const release = require('./release.cjs');
const { startUpdates } = require('./src/updates.cjs');

test('release packages pin a secure console and update feed and require signing', (t) => {
  const original = process.env;
  t.after(() => {
    process.env = original;
  });
  process.env = {
    ...original,
    APPLE_KEYCHAIN_PROFILE: 'test',
    OPPENHEIMER_CONSOLE_URL: 'https://console.example',
    OPPENHEIMER_UPDATE_URL: 'https://updates.example/mac/',
  };
  const config = release();
  assert.equal(config.forceCodeSigning, true);
  if (process.platform !== 'darwin') {
    assert.throws(() => config.afterSign({ electronPlatformName: 'darwin' }), /on a Mac/);
  }
  assert.equal(config.mac.notarize, true);
  assert.deepEqual(config.mac.target, ['dmg', 'zip']);
  assert.equal(config.win.target, 'nsis');
  assert.equal(config.extraMetadata.consoleUrl, 'https://console.example/');
  assert.equal(config.publish.url, 'https://updates.example/mac/');
  for (const key of ['OPPENHEIMER_UPDATE_URL', 'OPPENHEIMER_CONSOLE_URL']) {
    const valid = process.env[key];
    for (const bad of [
      '',
      'http://example.org',
      'https://user@example.org',
      'https://example.org/?test=1',
    ]) {
      process.env[key] = bad;
      assert.throws(release, /HTTPS/);
    }
    process.env[key] = valid;
  }
});

test('offline update checks are nonfatal and only an explicit restart installs', async (t) => {
  const updater = new EventEmitter();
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
  const updater = new EventEmitter();
  updater.checkForUpdates = async () => ({
    downloadPromise: Promise.reject(new Error('interrupted')),
  });
  const timer = startUpdates(updater);
  t.after(() => clearInterval(timer));
  await nextTurn();
});
