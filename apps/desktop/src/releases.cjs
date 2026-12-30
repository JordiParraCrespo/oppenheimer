// The signed release manifest: what the app trusts to update itself. The runner
// reads the same format, signed with the same offline key.
const { createPublicKey, verify } = require('node:crypto');
const { Provider } = require('electron-updater');
const { gt } = require('semver');

const SCHEMA = 'oppenheimer.release/v1';
const MANIFEST_TIMEOUT_MS = 30_000;
// An Ed25519 SubjectPublicKeyInfo is this fixed header and the raw 32-byte key.
const ED25519_HEADER = Buffer.from('302a300506032b6570032100', 'hex');
// The runner's manifests name architectures the way Go does.
const ARCHITECTURES = { x64: 'amd64', arm64: 'arm64' };

function isSignedBy(manifest, signature, keys) {
  const signatureBytes = Buffer.from(signature.trim(), 'base64');
  return keys.some((key) => {
    const der = Buffer.concat([ED25519_HEADER, Buffer.from(key, 'base64')]);
    return verify(
      null,
      manifest,
      createPublicKey({ key: der, format: 'der', type: 'spki' }),
      signatureBytes,
    );
  });
}

/** What electron-updater needs to know about a release, from a manifest one of `keys` signed. */
function readManifest({ manifest, signature, keys, url, channel, platform, arch }) {
  if (!isSignedBy(manifest, signature, keys)) {
    throw new Error(`${channel}.json is not signed by a key this app trusts`);
  }
  const release = JSON.parse(manifest.toString('utf8'));
  if (release.schema !== SCHEMA || release.channel !== channel) {
    throw new Error(`${channel}.json is not a ${SCHEMA} manifest of the ${channel} channel`);
  }
  const target = `${platform}/${ARCHITECTURES[arch] ?? arch}`;
  const artifact = release.artifacts[target];
  if (!artifact) throw new Error(`${release.version} has no build for ${target}`);
  if (!artifact.url.startsWith(`${url}/`)) {
    throw new Error(`${release.version} is not served from ${url}`);
  }
  return {
    version: release.version,
    releaseDate: release.releasedAt,
    files: [{ url: artifact.url, sha512: artifact.sha512, size: artifact.size }],
  };
}

async function fetchRelease(source, channel) {
  const signal = AbortSignal.timeout(MANIFEST_TIMEOUT_MS);
  const read = async (name) => {
    const response = await source.fetch(`${source.url}/${name}`, { signal, cache: 'no-store' });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  };
  const [manifest, signature] = await Promise.all([
    read(`${channel}.json`),
    read(`${channel}.json.sig`),
  ]);
  if (!manifest || !signature) return null;
  return readManifest({ ...source, channel, manifest, signature: signature.toString('utf8') });
}

/**
 * The newest release this app may take. A beta also follows stable, so whoever
 * tried a beta lands on the release it became.
 */
async function newestRelease(source) {
  const channels = source.channel === 'beta' ? ['beta', 'stable'] : ['stable'];
  const releases = (
    await Promise.all(channels.map((channel) => fetchRelease(source, channel)))
  ).filter(Boolean);
  if (releases.length === 0) throw new Error(`No release is published at ${source.url}`);
  return releases.reduce((best, next) => (gt(next.version, best.version) ? next : best));
}

/** Feeds electron-updater from the signed manifest instead of its own unsigned `latest.yml`. */
class SignedReleases extends Provider {
  constructor({ source }, _updater, runtimeOptions) {
    super(runtimeOptions);
    this.source = source;
  }

  getLatestVersion() {
    return newestRelease(this.source);
  }

  resolveFiles(release) {
    return release.files.map((info) => ({ url: new URL(info.url), info }));
  }
}

module.exports = { SignedReleases, newestRelease, readManifest };
