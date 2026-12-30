/**
 * Proves the time primitives stay loadable from a domain layer: every runtime
 * import under `src/time` is a relative one, a `node:` built-in,
 * `@oppenheimer/shared/time` (which imports nothing, its `portable.spec.ts`)
 * or `@oppenheimer/backend-ddd/domain`, which loads neither Nest nor TypeORM
 * (that entrypoint's own purity is `backend-ddd`'s `entrypoints.spec.ts`).
 * The regression it catches is an import from the `@oppenheimer/backend-ddd`
 * root, which drags TypeORM in with `ArgumentInvalidException`. It also proves
 * the errors the primitives throw are the very classes the ddd root exports,
 * so `instanceof` and the filter's mapping hold whichever entrypoint a
 * caller imports from, and that core's `Time` is the one a client or a domain
 * layer takes from `@oppenheimer/shared/time`, not a second class of that name.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import * as dddRoot from '@oppenheimer/backend-ddd';
import * as portable from '@oppenheimer/shared/time';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as core from '../../index';
import { FakeClock } from '../clock';
import { Duration } from '../duration';
import { Time } from '../time';

const TIME_DIR = resolve(__dirname, '..');
const ALLOWED_PACKAGES = ['@oppenheimer/backend-ddd/domain', '@oppenheimer/shared/time'];

/** Every specifier a module loads at runtime: `import type` and type-only names are erased by tsc. */
function runtimeSpecifiers(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022);
  const out: string[] = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    if (!statement.moduleSpecifier) continue;
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (clause?.isTypeOnly) continue;
      const named = clause?.namedBindings;
      if (
        clause &&
        !clause.name &&
        named &&
        ts.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((element) => element.isTypeOnly)
      ) {
        continue;
      }
    } else if (statement.isTypeOnly) {
      continue;
    }
    out.push((statement.moduleSpecifier as ts.StringLiteral).text);
  }
  return out;
}

const timeSources = readdirSync(TIME_DIR)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => join(TIME_DIR, name));

describe('the time primitives', () => {
  it('are read from clock.ts, duration.ts, errors.ts and time.ts', () => {
    expect(timeSources.map((file) => file.slice(TIME_DIR.length + 1)).sort()).toEqual([
      'clock.ts',
      'duration.ts',
      'errors.ts',
      'time.ts',
    ]);
  });

  it.each(timeSources.map((file) => [file.slice(TIME_DIR.length + 1), file]))(
    '%s loads no package but node built-ins, the portable primitives and @oppenheimer/backend-ddd/domain',
    (_name, file) => {
      const packages = runtimeSpecifiers(file).filter(
        (specifier) => !specifier.startsWith('.') && !specifier.startsWith('node:'),
      );
      expect(packages.filter((name) => !ALLOWED_PACKAGES.includes(name))).toEqual([]);
    },
  );

  it('throw the same exception classes the @oppenheimer/backend-ddd root exports', () => {
    expect(() => Duration.days(Number.NaN)).toThrow(dddRoot.ArgumentInvalidException);
    expect(() => Duration.days(Number.MAX_SAFE_INTEGER)).toThrow(
      dddRoot.ArgumentOutOfRangeException,
    );
    expect(() => Time.fromEpochMilliseconds(9e15)).toThrow(dddRoot.ArgumentOutOfRangeException);
    expect(() => Time.fromEpochMilliseconds(Number.POSITIVE_INFINITY)).toThrow(
      dddRoot.ArgumentInvalidException,
    );
    expect(() => new FakeClock('2030-01-01' as unknown as Time)).toThrow(
      dddRoot.ArgumentInvalidException,
    );
  });

  it('are the portable classes themselves, so a value from either import works in the other', () => {
    for (const name of ['Clock', 'Duration', 'FakeClock', 'Time', 'systemClock'] as const) {
      expect(core[name], name).toBe(portable[name]);
    }
    // A CommonJS caller (the API, compiled) and an ESM one must not each get their own copy.
    expect(createRequire(__filename)('@oppenheimer/shared/time').Time).toBe(core.Time);
    expect(() => portable.Duration.days(Number.NaN)).toThrow(dddRoot.ArgumentInvalidException);
  });

  it('unpack to plain data inside the props of an entity or a value object, as any value object does', () => {
    class Window extends dddRoot.ValueObject<{ since: Time; length: Duration }> {
      protected validate(): void {}
    }
    const since = Time.fromEpochMilliseconds(5);

    expect(new Window({ since, length: Duration.seconds(1) }).unpack()).toEqual({
      since: 5,
      length: 1_000,
    });
  });
});
