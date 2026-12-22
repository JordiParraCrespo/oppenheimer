import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * The run every `emit-*.cjs` generator shares. `--check` is what fails a
 * branch whose generated Go is stale, so a run that stopped at the first
 * stale file, or passed on one, would let the runner and the API disagree.
 * It exits the process, so it runs in one of its own.
 */
const EMITTER = fileURLToPath(new URL('../../../scripts/emitter.cjs', import.meta.url));

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'emitter-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function emit(outputs: Record<string, string>, ...flags: string[]) {
  const pairs = Object.entries(outputs).map(([name, content]) => [join(dir, name), content]);
  const script = `require(${JSON.stringify(EMITTER)}).emit('Test file', ${JSON.stringify(pairs)});`;
  return spawnSync(process.execPath, ['-e', script, '--', ...flags], {
    cwd: dir,
    encoding: 'utf8',
  });
}

describe('emit', () => {
  it('writes every output, making the folders they need', () => {
    expect(emit({ 'one.go': 'one\n', 'nested/two.json': 'two\n' }).status).toBe(0);
    expect(readFileSync(join(dir, 'one.go'), 'utf8')).toBe('one\n');
    expect(readFileSync(join(dir, 'nested/two.json'), 'utf8')).toBe('two\n');
  });

  it('checks without writing: names every stale file, none that is current, and fails', () => {
    writeFileSync(join(dir, 'one.go'), 'old\n');
    writeFileSync(join(dir, 'two.go'), 'two\n');
    writeFileSync(join(dir, 'three.go'), 'old\n');

    const run = emit({ 'one.go': 'one\n', 'two.go': 'two\n', 'three.go': 'three\n' }, '--check');

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('one.go is stale');
    expect(run.stderr).toContain('three.go is stale');
    expect(run.stderr).not.toContain('two.go');
    expect(readFileSync(join(dir, 'one.go'), 'utf8')).toBe('old\n');
  });

  it('passes a check when every file is current', () => {
    writeFileSync(join(dir, 'one.go'), 'one\n');
    expect(emit({ 'one.go': 'one\n' }, '--check').status).toBe(0);
  });
});
