/**
 * `oppctl` on the release it is given, with a stand-in for `docker`.
 *
 * A regression this catches: the landing page's service turned on by the
 * server's setting instead of by the release. The setting is written while the
 * release without the image is still running, compose then refuses that whole
 * release, and the next deploy finds no database to dump and cannot roll back.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const OPPCTL = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy/dev/bin/oppctl');

let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oppctl-'));
  for (const dir of ['bin', 'config', 'releases/one'])
    mkdirSync(join(root, dir), { recursive: true });
  symlinkSync(join(root, 'releases/one'), join(root, 'current'));
  writeFileSync(join(root, 'bin/docker'), `#!/bin/sh\necho "$*" >> "${root}/calls"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(root, 'config/host.env'), 'LANDING_HOSTNAME=example.test\n');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** The arguments `docker` gets for a compose call on a release with these images. */
function composeCall(releaseEnv) {
  writeFileSync(join(root, 'releases/one/release.env'), releaseEnv);
  const run = spawnSync('bash', [OPPCTL, 'logs'], {
    encoding: 'utf8',
    env: { ...process.env, OPP_ROOT: root, PATH: `${join(root, 'bin')}:${process.env.PATH}` },
  });
  assert.equal(run.status, 0, run.stderr);
  return readFileSync(join(root, 'calls'), 'utf8');
}

test('a release without the landing image runs without its service, hostname set or not', () => {
  assert.doesNotMatch(composeCall('API_IMAGE=api\n'), /--profile landing/);
});

test('a release with the landing image runs its service', () => {
  assert.match(composeCall('API_IMAGE=api\nLANDING_IMAGE=landing\n'), /--profile landing/);
});
