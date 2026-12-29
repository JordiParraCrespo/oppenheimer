/**
 * The desktop release from its built files to the address apps update from,
 * through the real scripts: manifest.mjs writes the manifest, sign-release.sh
 * signs it, and `oppctl publish-desktop` serves it beside the runner's release.
 *
 * A regression these catch: a publish that serves a file nobody signed, one
 * that drops the other channel, or one that touches the runner's release.
 *
 * The publish itself needs the GNU tools the server has (flock, mv -T).
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OPPCTL = join(ROOT, 'deploy/dev/bin/oppctl');
const SIGN = join(ROOT, 'scripts/runner/sign-release.sh');
const HOST = 'dev.example.test';
const FILES = [
  'mac-arm64.zip',
  'mac-arm64.dmg',
  'mac-x64.zip',
  'mac-x64.dmg',
  'linux-x86_64.AppImage',
];

const answers = (command, args, pattern) => {
  const r = spawnSync(command, args, { encoding: 'utf8' });
  return r.status === 0 && pattern.test(r.stdout);
};
const skip =
  !(answers('openssl', ['version'], /^OpenSSL 3/) && answers('flock', ['--version'], /./)) &&
  'needs OpenSSL 3 and the GNU tools of the server (Linux)';

let tmp;
let trusted;
let stranger;

before(() => {
  tmp = mkdtempSync(join(tmpdir(), 'desktop-publish-'));
  if (skip) return;
  [trusted, stranger] = ['trusted', 'stranger'].map((name) => {
    const path = join(tmp, `${name}.key`);
    execFileSync(SIGN, ['--keygen', path]);
    return { path, public: execFileSync(SIGN, ['--pubkey', path], { encoding: 'utf8' }).trim() };
  });
});
after(() => rmSync(tmp, { recursive: true, force: true }));

const writeManifest = (version, dir) =>
  spawnSync('node', [join(ROOT, 'scripts/desktop/manifest.mjs'), version, dir], {
    encoding: 'utf8',
    env: {
      ...process.env,
      RELEASE_BASE_URL: `https://${HOST}/releases`,
      RELEASE_PUBLIC_KEYS: trusted.public,
    },
  });

/** A release directory as the workflow leaves it, with a few bytes for each app. */
function release(name, version, key = trusted) {
  const dir = join(tmp, name);
  mkdirSync(dir);
  for (const file of FILES) {
    writeFileSync(join(dir, `Oppenheimer-${version}-${file}`), `${file} ${version}\n`);
  }
  const r = writeManifest(version, dir);
  assert.equal(r.status, 0, r.stderr);
  const channel = r.stdout.trim();
  if (key) execFileSync(SIGN, [join(dir, `${channel}.json`), key.path]);
  return dir;
}

/** A server that already publishes a runner. */
function server(name) {
  const root = join(tmp, name);
  mkdirSync(join(root, 'config'), { recursive: true });
  mkdirSync(join(root, 'public/releases'), { recursive: true });
  writeFileSync(join(root, 'config/host.env'), `DEV_HOSTNAME=${HOST}\n`);
  writeFileSync(join(root, 'public/releases/stable.json'), 'the runner’s');
  writeFileSync(join(root, 'public/install.sh'), `RELEASE_PUBLIC_KEYS="${trusted.public}"\n`);
  return root;
}

const publish = (root, ...args) =>
  spawnSync('bash', [OPPCTL, 'publish-desktop', ...args], {
    encoding: 'utf8',
    env: { ...process.env, OPP_ROOT: root },
  });

function refuses(root, dir, reason) {
  const r = publish(root, dir);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, reason);
  assert.equal(existsSync(join(root, 'public/desktop')), false);
  assert.deepEqual(readdirSync(join(root, 'public/.desktop')), []);
}

test('each channel is published without losing the other or touching the runner', { skip }, () => {
  const root = server('srv-channels');
  for (const [name, version] of [
    ['stable-1', '1.0.0'],
    ['beta-1', '1.1.0-beta.1'],
  ]) {
    const r = publish(root, release(name, version));
    assert.equal(r.status, 0, r.stderr);
  }
  const live = join(root, 'public/desktop');
  assert.match(readlinkSync(live), /^\.desktop\/\d{8}T\d{6}Z-1\.1\.0-beta\.1$/);
  const version = (channel) =>
    JSON.parse(readFileSync(join(live, `${channel}.json`), 'utf8')).version;
  assert.equal(version('stable'), '1.0.0');
  assert.equal(version('beta'), '1.1.0-beta.1');
  for (const file of FILES) {
    assert.ok(existsSync(join(live, `Oppenheimer-1.0.0-${file}`)), file);
    assert.ok(existsSync(join(live, `Oppenheimer-1.1.0-beta.1-${file}`)), file);
  }
  assert.equal(readFileSync(join(root, 'public/releases/stable.json'), 'utf8'), 'the runner’s');
});

test('publish-dev.sh signs what was built and hands it to the server, and refuses a key the app does not trust', {
  skip,
}, () => {
  const root = server('srv-client');
  const bin = join(tmp, 'bin');
  mkdirSync(bin);
  // Runs the remote command here: admin@host sudo -u deploy oppctl <args>.
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh\nshift 5\nexec bash "${OPPCTL}" "$@"\n`, {
    mode: 0o755,
  });
  const client = (version, key, dir) =>
    spawnSync('bash', [join(ROOT, 'scripts/desktop/publish-dev.sh'), version, key.path], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        OPP_ROOT: root,
        DEV_SSH_HOST: 'server',
        DEV_HOSTNAME: HOST,
        RELEASE_DIR: dir,
      },
    });
  const built = release('client', '1.0.0-beta.1', null);
  const refused = client('1.0.0-beta.1', stranger, built);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /does not include .*stranger\.key's public key/);
  assert.equal(existsSync(join(root, 'public/desktop')), false);

  const r = client('1.0.0-beta.1', trusted, built);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /releases\/desktop\/Oppenheimer-1\.0\.0-beta\.1-mac-arm64\.dmg/);
  assert.ok(existsSync(join(root, 'public/desktop/beta.json.sig')));
});

test('--check publishes nothing', { skip }, () => {
  const root = server('srv-check');
  assert.equal(publish(root, '--check', release('check', '1.0.0')).status, 0);
  assert.equal(existsSync(join(root, 'public/desktop')), false);
});

test('a release that is unsigned, signed by another key or changed after signing is refused', {
  skip,
}, () => {
  refuses(server('srv-unsigned'), release('unsigned', '1.0.0', null), /has no stable\.json\.sig/);
  refuses(server('srv-stranger'), release('stranger', '1.0.0', stranger), /does not verify/);

  const changed = release('changed', '1.0.0');
  writeFileSync(join(changed, 'Oppenheimer-1.0.0-mac-arm64.zip'), 'something else\n');
  refuses(server('srv-changed'), changed, /mac-arm64\.zip does not match stable\.json/);

  const extra = release('extra', '1.0.0');
  writeFileSync(join(extra, 'notes.txt'), 'hi\n');
  refuses(server('srv-extra'), extra, /has notes\.txt, which no manifest names/);
});

test('a manifest is not written while a computer’s build is missing', { skip }, () => {
  const dir = join(tmp, 'partial');
  cpSync(release('whole', '1.0.0', null), dir, { recursive: true });
  rmSync(join(dir, 'Oppenheimer-1.0.0-mac-x64.zip'));
  const r = writeManifest('1.0.0', dir);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /mac-x64\.zip is missing/);
});

test('the runner’s notarization key becomes the .p8 it was made from', () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  const path = join(tmp, 'notary.p8');
  const json = {
    issuer_id: 'issuer',
    key_id: 'KEYID',
    private_key: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  };
  const out = execFileSync('node', [join(ROOT, 'scripts/desktop/notary-key.mjs'), path], {
    encoding: 'utf8',
    env: { ...process.env, NOTARY_KEY: JSON.stringify(json) },
  });
  assert.equal(readFileSync(path, 'utf8'), pem);
  assert.equal(out, `APPLE_API_KEY=${path}\nAPPLE_API_KEY_ID=KEYID\nAPPLE_API_ISSUER=issuer\n`);
});
