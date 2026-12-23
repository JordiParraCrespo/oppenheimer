import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import packageJson from '../../../package.json';

/**
 * Which files the generators write. `--check` compares only what a generator
 * lists, so one that dropped a file, or did nothing when run, would pass it
 * while the committed copy went stale. The scripts run with the shared `emit`
 * replaced by one that keeps the paths.
 */
const ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));
const SCRIPTS = join(ROOT, 'packages/shared/scripts');
const RUNNER = join(ROOT, 'apps/runner/internal');

const generators = readdirSync(SCRIPTS).filter((name) => /^emit-.*\.cjs$/.test(name));

/**
 * The paths each script hands `emit` when only required, then when run as the
 * main module: one process for them all, since each start loads the protocol.
 */
const CODE = `
  const Module = require('node:module');
  const handed = { required: [], run: [] };
  let how = 'required';
  require(${JSON.stringify(join(SCRIPTS, 'emitter.cjs'))}).emit = (_what, outputs) =>
    handed[how].push(...outputs.map(([path]) => path));
  const scripts = ${JSON.stringify(generators.map((name) => join(SCRIPTS, name)))};
  for (const script of scripts) require(script);
  how = 'run';
  for (const script of scripts) {
    delete require.cache[script];
    Module._load(script, null, true);
  }
  console.log(JSON.stringify(handed));
`;

let handed: { required: string[]; run: string[] };

beforeAll(() => {
  const child = spawnSync(process.execPath, ['-e', CODE], { encoding: 'utf8' });
  expect(child.stderr).toBe('');
  handed = JSON.parse(child.stdout);
});

it('writes every generated file of the runner and the protocol schema, each once', () => {
  const committed = readdirSync(RUNNER, { recursive: true, encoding: 'utf8' })
    .filter((path) => /(\.gen|_gen_test)\.go$/.test(path))
    .map((path) => join('apps/runner/internal', path));

  expect(handed.run.map((path) => relative(ROOT, path)).sort()).toEqual(
    [
      ...committed,
      'packages/shared/protocol-schema/protocol.schema.json',
      'packages/shared/protocol-schema/samples.json',
    ].sort(),
  );
});

// The specs that compare a render with the committed file require these scripts.
it('writes nothing when a spec requires a generator', () => {
  expect(handed.required).toEqual([]);
});

it.each(['build', 'check:generated'] as const)('runs every generator in `%s`', (script) => {
  const command = packageJson.scripts[script];
  expect(generators.filter((name) => !command.includes(`scripts/${name}`))).toEqual([]);
});
