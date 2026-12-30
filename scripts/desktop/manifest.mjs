#!/usr/bin/env node
/**
 * Writes the desktop release's manifest beside its artifacts: the runner's
 * format (`oppenheimer.release/v1`), unsigned until scripts/desktop/publish-dev.sh
 * signs it with the offline key.
 *
 *   RELEASE_BASE_URL=https://<host>/releases RELEASE_PUBLIC_KEYS=<key> \
 *     node scripts/desktop/manifest.mjs <version> <directory of artifacts>
 *
 * Prints the channel the version is released on.
 * `darwin/arm64` and the like are what an installed app downloads to update itself;
 * `darwin/arm64/installer` is what a person downloads the first time.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { channelOf } from '../../apps/desktop/channel.cjs';

const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/;

/** The file of each target, as `artifactName` in apps/desktop/builder.cjs names it. */
const TARGETS = {
  'darwin/arm64': 'mac-arm64.zip',
  'darwin/arm64/installer': 'mac-arm64.dmg',
  'darwin/amd64': 'mac-x64.zip',
  'darwin/amd64/installer': 'mac-x64.dmg',
  'linux/amd64': 'linux-x86_64.AppImage',
};

async function digests(path) {
  const sha256 = createHash('sha256');
  const sha512 = createHash('sha512');
  await pipeline(createReadStream(path), async (chunks) => {
    for await (const chunk of chunks) {
      sha256.update(chunk);
      sha512.update(chunk);
    }
  });
  // electron-updater compares a base64 SHA-512; the server and a person, a hex SHA-256.
  return { sha256: sha256.digest('hex'), sha512: sha512.digest('base64') };
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

const [version, directory] = process.argv.slice(2);
const { RELEASE_BASE_URL = '', RELEASE_PUBLIC_KEYS = '' } = process.env;
if (!version || !directory) fail('usage: manifest.mjs <version> <directory of artifacts>');
if (!VERSION.test(version)) fail(`version ${version} is not x.y.z[-pre]`);
if (!RELEASE_BASE_URL.startsWith('https://')) fail('set RELEASE_BASE_URL to an https:// URL');
const publicKeys = RELEASE_PUBLIC_KEYS.split(/\s+/).filter(Boolean);
if (publicKeys.length === 0) fail('RELEASE_PUBLIC_KEYS is empty');

const base = `${RELEASE_BASE_URL.replace(/\/$/, '')}/desktop`;
const artifacts = {};
const sums = [];
for (const [target, suffix] of Object.entries(TARGETS)) {
  const file = `Oppenheimer-${version}-${suffix}`;
  const path = join(directory, file);
  if (!existsSync(path)) fail(`${file} is missing from ${directory}`);
  const { sha256, sha512 } = await digests(path);
  artifacts[target] = { url: `${base}/${file}`, sha256, sha512, size: statSync(path).size };
  sums.push(`${sha256}  ./${file}`);
}

const channel = channelOf(version);
const releasedAt = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
writeFileSync(
  join(directory, `${channel}.json`),
  JSON.stringify({
    schema: 'oppenheimer.release/v1',
    channel,
    version,
    releasedAt,
    // The keys this build trusts: publish-dev.sh refuses to sign with another one.
    publicKeys,
    artifacts,
  }),
);
writeFileSync(join(directory, 'SHA256SUMS'), `${sums.join('\n')}\n`);
console.log(channel);
