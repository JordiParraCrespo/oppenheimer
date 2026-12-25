// `backend-package.cjs` and `portable-package.cjs` run by dependency-cruiser
// itself on two fixture packages each, under `__fixtures__/`: `clean` is how a
// package is meant to sit, `leaky` breaks its rules each way it can.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// The package exports only its API (`src/main/index.mjs`); the CLI is the
// `depcruise` every package's `arch` script runs, three folders up from it.
const CLI = join(
  fileURLToPath(import.meta.resolve('dependency-cruiser')),
  '..',
  '..',
  '..',
  'bin',
  'dependency-cruise.mjs',
);

function cruise(fixture, rules = 'backend-package') {
  const cwd = join(HERE, '__fixtures__', rules, fixture);
  const json = execFileSync(
    process.execPath,
    [CLI, 'src', '--config', '.dependency-cruiser.cjs', '--output-type', 'json'],
    { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  return JSON.parse(json).summary.violations.map((v) => ({
    rule: v.rule.name,
    from: v.from,
    to: v.to,
  }));
}

const byRule = (violations, rule) =>
  violations
    .filter((v) => v.rule === rule)
    .map((v) => `${v.from} -> ${v.to}`)
    .sort();

describe('no-test-code-at-runtime', () => {
  it('lets tests reach production and fixtures, and production reach testing/', () => {
    assert.deepEqual(cruise('clean'), []);
  });

  it('fails production that reaches a spec or __tests__, directly or through another file', () => {
    assert.deepEqual(byRule(cruise('leaky'), 'no-test-code-at-runtime'), [
      'src/greeter.ts -> src/__tests__/fixtures/names.ts',
      'src/index.ts -> src/__tests__/fixtures/names.ts',
      'src/index.ts -> src/__tests__/seed.ts',
      'src/index.ts -> src/greeter.spec.ts',
      'src/relay.ts -> src/greeter.spec.ts',
      'src/testing/index.ts -> src/__tests__/seed.ts',
    ]);
  });
});

describe('imports-only-itself', () => {
  it('lets a portable package import its own files, and its tests anything', () => {
    assert.deepEqual(cruise('clean', 'portable-package'), []);
  });

  it('fails a Node module, a library, a file outside src/ and a type from any of them', () => {
    const violations = cruise('leaky', 'portable-package');
    const targets = violations
      .filter((v) => v.rule === 'imports-only-itself')
      .map((v) => v.to.replace(/^.*node_modules\/(dependency-cruiser)\/.*$/, '$1'));
    assert.deepEqual(targets.sort(), ['crypto', 'dependency-cruiser', 'fs', 'outside.ts']);
    assert.deepEqual(byRule(violations, 'no-test-code-at-runtime'), [
      'src/index.ts -> src/__tests__/seed.ts',
    ]);
  });
});
