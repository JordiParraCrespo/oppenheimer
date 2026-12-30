const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const test = require('node:test');
const { newestRelease } = require('./src/releases.cjs');

const URL_BASE = 'https://console.example/releases/desktop';

function signer() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { key: raw.toString('base64'), sign: (bytes) => sign(null, bytes, privateKey) };
}
const trusted = signer();
const stranger = signer();

function manifest(channel, version, changes = {}) {
  return {
    schema: 'oppenheimer.release/v1',
    channel,
    version,
    releasedAt: '2026-12-30T00:00:00Z',
    artifacts: {
      'darwin/arm64': {
        url: `${URL_BASE}/Oppenheimer-${version}-mac-arm64.zip`,
        sha512: 'digest',
        size: 7,
      },
    },
    ...changes,
  };
}

/** Serves `published` ({ stable, beta }) as the release host does, each signed by `by`. */
function source(channel, published, by = trusted) {
  const files = {};
  for (const [name, content] of Object.entries(published)) {
    const bytes = Buffer.from(JSON.stringify(content));
    files[`${URL_BASE}/${name}.json`] = bytes;
    files[`${URL_BASE}/${name}.json.sig`] = Buffer.from(by.sign(bytes).toString('base64'));
  }
  return {
    url: URL_BASE,
    channel,
    keys: [trusted.key],
    platform: 'darwin',
    arch: 'arm64',
    fetch: async (url) => new Response(files[url], { status: files[url] ? 200 : 404 }),
    files,
  };
}

test('a signed release gives the updater this computer’s file and its digest', async () => {
  const release = await newestRelease(source('stable', { stable: manifest('stable', '1.0.0') }));
  assert.equal(release.version, '1.0.0');
  assert.deepEqual(release.files, [
    { url: `${URL_BASE}/Oppenheimer-1.0.0-mac-arm64.zip`, sha512: 'digest', size: 7 },
  ]);
});

test('a manifest signed by another key, or edited after signing, is refused', async () => {
  const published = { stable: manifest('stable', '1.0.0') };
  await assert.rejects(newestRelease(source('stable', published, stranger)), /not signed/);

  const edited = source('stable', published);
  const path = `${URL_BASE}/stable.json`;
  edited.files[path] = Buffer.from(edited.files[path].toString().replaceAll('1.0.0', '9.0.0'));
  await assert.rejects(newestRelease(edited), /not signed/);
});

test('a signed manifest cannot stand in for another channel or point at another host', async () => {
  await assert.rejects(
    newestRelease(source('stable', { stable: manifest('beta', '2.0.0-beta.1') })),
    /stable channel/,
  );
  const elsewhere = manifest('stable', '1.0.0');
  elsewhere.artifacts['darwin/arm64'].url = 'https://elsewhere.example/app.zip';
  await assert.rejects(newestRelease(source('stable', { stable: elsewhere })), /not served from/);
});

test('a beta takes the newer of the two channels, and stable never sees a beta', async () => {
  const beta = manifest('beta', '1.1.0-beta.2');
  const before = { beta, stable: manifest('stable', '1.0.0') };
  assert.equal((await newestRelease(source('beta', before))).version, '1.1.0-beta.2');
  assert.equal((await newestRelease(source('stable', before))).version, '1.0.0');

  const after = { beta, stable: manifest('stable', '1.1.0') };
  assert.equal((await newestRelease(source('beta', after))).version, '1.1.0');
  // Before the first stable release there is only a beta to read.
  assert.equal((await newestRelease(source('beta', { beta }))).version, '1.1.0-beta.2');
});

test('a release without a build for this computer, or no release at all, is an error', async () => {
  const intel = { ...source('stable', { stable: manifest('stable', '1.0.0') }), arch: 'x64' };
  await assert.rejects(newestRelease(intel), /no build for darwin\/amd64/);
  await assert.rejects(newestRelease(source('stable', {})), /No release is published/);
});
