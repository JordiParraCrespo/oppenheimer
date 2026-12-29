const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { parse } = require('semver');
const base = require('./builder.cjs');

const ED25519_KEY = /^[A-Za-z0-9+/]{43}=$/;

function endpoint(name, value) {
  const url = URL.parse(value ?? '');
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`Set ${name} to an HTTPS URL without credentials, query or fragment`);
  }
  return url;
}

function releaseVersion() {
  const version = parse(process.env.DESKTOP_VERSION);
  if (!version) throw new Error('Set DESKTOP_VERSION to the version to build, such as 0.1.0');
  return { version: version.version, channel: version.prerelease.length > 0 ? 'beta' : 'stable' };
}

function releaseKeys() {
  const keys = (process.env.RELEASE_PUBLIC_KEYS ?? '').split(/\s+/).filter(Boolean);
  if (keys.length === 0 || !keys.every((key) => ED25519_KEY.test(key))) {
    throw new Error(
      'Set RELEASE_PUBLIC_KEYS to the public half of the release key (scripts/runner/sign-release.sh --pubkey): without it the app refuses every update',
    );
  }
  return keys;
}

module.exports = () => {
  const { version, channel } = releaseVersion();
  const keys = releaseKeys();
  const releases = endpoint('RELEASE_BASE_URL', process.env.RELEASE_BASE_URL);
  const url = `${releases.href.replace(/\/$/, '')}/desktop`;
  // The deployment that serves the releases is the console, unless told otherwise.
  const consoleUrl = endpoint(
    'OPPENHEIMER_CONSOLE_URL',
    process.env.OPPENHEIMER_CONSOLE_URL || releases.origin,
  ).href;
  if (
    process.platform === 'darwin' &&
    !process.env.APPLE_KEYCHAIN_PROFILE &&
    !process.env.APPLE_ID &&
    !process.env.APPLE_API_KEY
  ) {
    throw new Error('Configure Apple notarization credentials before building a release');
  }
  return {
    ...base,
    // The builder can run this hook even when it skipped signing.
    afterSign({ electronPlatformName, appOutDir }) {
      if (electronPlatformName !== 'darwin') return;
      if (process.platform !== 'darwin') throw new Error('Sign macOS releases on a Mac');
      const bundle = join(appOutDir, `${base.productName}.app`);
      execFileSync('codesign', ['--verify', '--deep', '--strict', bundle]);
      execFileSync('xcrun', ['stapler', 'validate', bundle]);
    },
    forceCodeSigning: true,
    mac: { ...base.mac, type: 'distribution', notarize: true },
    extraMetadata: { version, release: { consoleUrl, feed: { url, channel, keys } } },
    // Only for the updater's cache folder, which electron-builder writes beside
    // a feed: the app reads the signed manifest (src/releases.cjs).
    publish: { provider: 'generic', url },
  };
};
