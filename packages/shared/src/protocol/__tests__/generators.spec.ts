import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import packageJson from '../../../package.json';

/**
 * `scripts/generate.cjs` against a scratch repository holding only the scripts
 * and this build's `dist/`: a generator finds its outputs from where the script
 * lies, so the committed files are compared with and never written.
 */
const ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));
const SHARED = 'packages/shared';
const RUNNER = 'apps/runner/internal';
const GO_FILE = `${RUNNER}/link/protocol.gen.go`;
const TURN_FILE = `${RUNNER}/link/turn_event.gen.go`;
const SCHEMA = `${SHARED}/protocol-schema/protocol.schema.json`;

let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'shared-generate-'));
  mkdirSync(join(scratch, SHARED), { recursive: true });
  cpSync(join(ROOT, SHARED, 'scripts'), join(scratch, SHARED, 'scripts'), { recursive: true });
  symlinkSync(join(ROOT, SHARED, 'dist'), join(scratch, SHARED, 'dist'));
});

afterEach(() => rmSync(scratch, { recursive: true, force: true }));

function run(...args: string[]) {
  const script = join(scratch, SHARED, 'scripts/generate.cjs');
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    cwd: join(scratch, SHARED),
  });
  return { status, stdout, stderr };
}

const filesUnder = (root: string, dir: string) =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
        .map((path) => `${dir}/${path}`)
        .filter((path) => statSync(join(root, path)).isFile())
    : [];

/** Every generated file under a repository root, by path. */
const generated = (root: string) =>
  Object.fromEntries(
    [
      ...filesUnder(root, RUNNER).filter((path) => /(\.gen|_gen_test)\.go$/.test(path)),
      ...filesUnder(root, `${SHARED}/protocol-schema`).filter(
        // The frozen copy is a release's (`protocol:release`), not a generator's.
        (path) => !path.endsWith('/released.schema.json'),
      ),
    ]
      .sort()
      .map((path) => [path, readFileSync(join(root, path), 'utf8')]),
  );

// Each case starts the generators in processes of their own, which take over ten
// times as long on a machine busy with the rest of CI.
vi.setConfig({ testTimeout: 60_000 });

describe('generate', () => {
  it('writes every committed generated file, byte for byte, from a tree holding none', () => {
    expect(run()).toMatchObject({ status: 0, stderr: '' });
    expect(generated(scratch)).toEqual(generated(ROOT));
  });

  it('restores a stale and a missing file', () => {
    run();
    appendFileSync(join(scratch, SCHEMA), 'edited');
    rmSync(join(scratch, GO_FILE));

    expect(run().status).toBe(0);
    expect(generated(scratch)).toEqual(generated(ROOT));
  });
});

describe('generate --check', () => {
  it('passes on current files', () => {
    run();
    expect(run('--check')).toMatchObject({ status: 0, stderr: '' });
  });

  it('names every stale and missing file and the command that fixes them, and writes nothing', () => {
    run();
    appendFileSync(join(scratch, SCHEMA), 'edited');
    appendFileSync(join(scratch, TURN_FILE), 'edited');
    rmSync(join(scratch, GO_FILE));
    const before = generated(scratch);

    const { status, stderr } = run('--check');

    expect(status).toBe(1);
    expect(stderr.trim().split('\n')).toEqual([
      `${GO_FILE} is missing`,
      `${TURN_FILE} is stale`,
      `${SCHEMA} is stale`,
      'run pnpm --filter @oppenheimer/shared generate and commit the result',
    ]);
    expect(generated(scratch)).toEqual(before);
  });

  it('says to build when there is no build to read, rather than that a file is stale', () => {
    rmSync(join(scratch, SHARED, 'dist'));
    const { status, stderr } = run('--check');
    expect(status).toBe(1);
    expect(stderr.trim()).toBe(
      'packages/shared/dist is missing; run pnpm turbo run build --filter=@oppenheimer/shared',
    );
  });
});

// Turborepo caches `build` by its inputs and restores only `dist/`: a build that
// wrote the committed files left them alone on a cache hit.
it('keeps the generators out of the cached build', () => {
  expect(packageJson.scripts.build).not.toMatch(/generate|emit-/);
});
