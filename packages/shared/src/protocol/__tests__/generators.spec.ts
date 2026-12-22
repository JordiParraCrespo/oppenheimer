import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import packageJson from '../../../package.json';

/**
 * Which files the generators write. `--check` compares only what a generator
 * lists, so one that dropped a file, or did nothing when run, would pass it
 * while the committed copy went stale. Each script runs in a process of its
 * own with the shared `emit` replaced by one that prints its paths.
 */
const ROOT = fileURLToPath(new URL('../../../../..', import.meta.url));
const SCRIPTS = join(ROOT, 'packages/shared/scripts');
const RUNNER = join(ROOT, 'apps/runner/internal');

const generators = readdirSync(SCRIPTS).filter((name) => /^emit-.*\.cjs$/.test(name));

/** The paths `emit` is handed when the generators are run, or only required. */
function handedToEmit(how: 'run' | 'required'): string[] {
  return generators.flatMap((name) => {
    const script = join(SCRIPTS, name);
    const code = `
      require(${JSON.stringify(join(SCRIPTS, 'emitter.cjs'))}).emit = (_what, outputs) =>
        console.log(outputs.map(([path]) => path).join('\\n'));
      process.argv[1] = ${JSON.stringify(script)};
      ${how === 'run' ? "require('node:module').runMain();" : `require(${JSON.stringify(script)});`}
    `;
    const run = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    return run.stdout.split('\n').filter(Boolean);
  });
}

it('writes every generated file of the runner and the protocol schema, each once', () => {
  const committed = readdirSync(RUNNER, { recursive: true, encoding: 'utf8' })
    .filter((path) => /(\.gen|_gen_test)\.go$/.test(path))
    .map((path) => join('apps/runner/internal', path));

  expect(
    handedToEmit('run')
      .map((path) => relative(ROOT, path))
      .sort(),
  ).toEqual(
    [
      ...committed,
      'packages/shared/protocol-schema/protocol.schema.json',
      'packages/shared/protocol-schema/samples.json',
    ].sort(),
  );
});

// The specs that compare a render with the committed file require these scripts.
it('writes nothing when a spec requires a generator', () => {
  expect(handedToEmit('required')).toEqual([]);
});

it.each(['build', 'check:generated'] as const)('runs every generator in `%s`', (script) => {
  const command = packageJson.scripts[script];
  expect(generators.filter((name) => !command.includes(`scripts/${name}`))).toEqual([]);
});
