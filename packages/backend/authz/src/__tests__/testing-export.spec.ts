import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * `@oppenheimer/backend-authz/testing` as another package sees it: the
 * package built with its own tsconfig into a scratch `node_modules`, then
 * reached by a CommonJS `require`, a Node ESM `import` and `tsc` under each
 * module resolution the repository uses. Vitest itself reads `src/`, so a
 * missing or wrong export map entry would pass every other spec here.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { resolve } = createRequire(join(root, 'package.json'));
/** What builds the package, and the 6 that builds the API: only 6 has `node10`. */
const builder = resolve('@oppenheimer/tsconfig/tsc-native.mjs');
const tsc = resolve('typescript/bin/tsc');

let scratch: string;

function write(files: Record<string, string>): void {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(scratch, path)), { recursive: true });
    writeFileSync(join(scratch, path), contents);
  }
}

function node(file: string): unknown {
  return JSON.parse(execFileSync(process.execPath, [file], { cwd: scratch, encoding: 'utf8' }));
}

/** `tsc --noEmit` over one consumer; answers its diagnostics, empty when it compiles. */
function typecheck(file: string, options: string[]): string {
  try {
    execFileSync(
      process.execPath,
      [
        tsc,
        '--ignoreConfig',
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--types',
        'node',
        ...options,
        file,
      ],
      { cwd: scratch, encoding: 'utf8' },
    );
    return '';
  } catch (error) {
    return String((error as { stdout?: string }).stdout ?? error);
  }
}

// Two fixtures from different permission sets, interleaved: each answers for
// its own rules, so one test's role cannot leak into another's.
const fixtures = (load: string) => `
const ownerOnly = testing.expectAbility(
  [{ action: 'update', subject: 'Session', conditions: { ownerId: '\${user.id}' } }],
  { user: { id: 'alice' } },
);
const readOnly = testing.expectAbility([{ action: 'read', subject: 'Session' }]);
ownerOnly.canOn('update', 'Session', { ownerId: 'alice' });
readOnly.can('read', 'Session').cannot('update', 'Session');
ownerOnly.cannotOn('update', 'Session', { ownerId: 'bob' }).cannot('read', 'Session');
let refused = false;
try { readOnly.can('update', 'Session'); } catch { refused = true; }
${load}
`;

const report = `({
  exports: Object.keys(testing).filter((key) => key !== 'default' && key !== '__esModule').sort(),
  sameFactory: testing.expectAbility === root.expectAbility,
  sameClass: testing.AbilityAssertions === root.AbilityAssertions,
  instanceOfRoot: readOnly instanceof root.AbilityAssertions,
  independent: ownerOnly.ability !== readOnly.ability,
  refused,
})`;

const expected = {
  exports: ['AbilityAssertions', 'expectAbility'],
  sameFactory: true,
  sameClass: true,
  instanceOfRoot: true,
  independent: true,
  refused: true,
};

const consumerTs = `
import { AbilityAssertions, type ExpectAbilityContext, expectAbility } from '@oppenheimer/backend-authz/testing';
import * as root from '@oppenheimer/backend-authz';

const context: ExpectAbilityContext = { user: { id: 'alice' } };
const fixture: AbilityAssertions = expectAbility([{ action: 'read', subject: 'Session' }], context);
const fromRoot: root.AbilityAssertions = fixture;
fromRoot.can('read', 'Session');
// @ts-expect-error a permission is a rule, not a string
expectAbility(['read Session']);
// @ts-expect-error the testing entry exports only the harness
import type { AuthzModule } from '@oppenheimer/backend-authz/testing';
`;

beforeAll(() => {
  // Inside the workspace's node_modules, so the build's own dependencies
  // resolve from it the way they do for the API, hoisted to the root.
  mkdirSync(join(root, 'node_modules'), { recursive: true });
  scratch = mkdtempSync(join(root, 'node_modules', '.testing-export-'));
  const pkg = join(scratch, 'node_modules', '@oppenheimer', 'backend-authz');
  mkdirSync(pkg, { recursive: true });
  execFileSync(
    process.execPath,
    [builder, '-p', join(root, 'tsconfig.json'), '--outDir', join(pkg, 'dist')],
    {
      cwd: root,
      encoding: 'utf8',
    },
  );
  cpSync(join(root, 'package.json'), join(pkg, 'package.json'));

  write({
    // A package of its own: without one, tsc takes the consumer for part of this
    // package and resolves its name to the workspace's `dist`, stale or missing.
    'package.json': JSON.stringify({ name: 'testing-consumer' }),
    'consumer.cjs': `
const testing = require('@oppenheimer/backend-authz/testing');
const root = require('@oppenheimer/backend-authz');
${fixtures(`console.log(JSON.stringify(${report}));`)}`,
    'consumer.mjs': `
import * as testing from '@oppenheimer/backend-authz/testing';
import * as root from '@oppenheimer/backend-authz';
${fixtures(`console.log(JSON.stringify(${report}));`)}`,
    'consumer.ts': consumerTs,
    'consumer.mts': consumerTs,
  });
}, 300_000);

afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

// Each case spawns `node` or `tsc`: under two seconds alone, but a `tsc` took 91s
// beside `turbo run test` over every package on four cores, so a minute is short.
describe('@oppenheimer/backend-authz/testing, built', { timeout: 180_000 }, () => {
  it('is required from CommonJS, as the same harness the root exports', () => {
    expect(node('consumer.cjs')).toEqual(expected);
  });

  it('is imported from Node ESM, as the same harness the root exports', () => {
    expect(node('consumer.mjs')).toEqual(expected);
  });

  it.each([
    [
      'node10 (the build of the API)',
      'consumer.ts',
      ['--module', 'commonjs', '--moduleResolution', 'node10', '--ignoreDeprecations', '6.0'],
    ],
    ['node16, CommonJS', 'consumer.ts', ['--module', 'node16', '--moduleResolution', 'node16']],
    ['node16, ESM', 'consumer.mts', ['--module', 'node16', '--moduleResolution', 'node16']],
    ['bundler', 'consumer.ts', ['--module', 'esnext', '--moduleResolution', 'bundler']],
  ])('types it under %s', (_name, file, options) => {
    expect(typecheck(file, options)).toBe('');
  });
});
