/**
 * The package's three entrypoints: `.` (everything, as before), `./domain`
 * (the pure building blocks) and `./persistence` (TypeORM, the outbox and
 * paging). Proves that `./domain` reaches no runtime package but Node's own,
 * so a domain file can load `Entity` or `ValueObject` without TypeORM; that
 * the two subpaths split the root barrel with no name lost, added or shared
 * and every export is the same binding the root hands out, so `instanceof`
 * holds across entrypoints; and that package.json declares each subpath for
 * `require`, `import` and the types, including under the `node` resolution
 * the API compiles with, which reads `typesVersions` and not `exports`.
 * The walk reads the source, so it needs no build; the built `dist` resolves
 * through the same `export` statements tsc copies across.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as domain from '../domain';
import * as root from '../index';
import * as persistence from '../persistence';

const SRC = resolve(__dirname, '..');
const PACKAGE_JSON = JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8')) as {
  exports: Record<string, Record<string, string>>;
  typesVersions?: Record<string, Record<string, string[]>>;
};

/** Every specifier a module loads at runtime: `import type` and type-only names are erased by tsc. */
function runtimeSpecifiers(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022);
  const out: string[] = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (clause?.isTypeOnly) continue;
      const named = clause?.namedBindings;
      const onlyTypes =
        clause &&
        !clause.name &&
        named &&
        ts.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((element) => element.isTypeOnly);
      if (onlyTypes) continue;
      out.push((statement.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      if (statement.isTypeOnly) continue;
      const named = statement.exportClause;
      if (
        named &&
        ts.isNamedExports(named) &&
        named.elements.every((element) => element.isTypeOnly)
      ) {
        continue;
      }
      out.push((statement.moduleSpecifier as ts.StringLiteral).text);
    }
  }
  return out;
}

/** The packages a module pulls in at runtime, following its relative imports through the source. */
function runtimePackagesOf(entry: string): Set<string> {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const specifier of runtimeSpecifiers(file)) {
      if (specifier.startsWith('.')) visit(`${resolve(dirname(file), specifier)}.ts`);
      else packages.add(specifier);
    }
  };
  visit(entry);
  return packages;
}

describe('the ./domain entrypoint', () => {
  it('loads no package but Node built-ins, so neither TypeORM nor Nest comes with Entity', () => {
    const packages = [...runtimePackagesOf(join(SRC, 'domain.ts'))];
    expect(packages.filter((name) => !name.startsWith('node:'))).toEqual([]);
  });

  it('is read by a walk that does see TypeORM where it is loaded', () => {
    expect([...runtimePackagesOf(join(SRC, 'persistence.ts'))]).toContain('typeorm');
  });

  it('carries the pure building blocks a domain file extends', () => {
    expect(Object.keys(domain)).toEqual(
      expect.arrayContaining([
        'AggregateRoot',
        'Entity',
        'ValueObject',
        'VersionedAggregateRoot',
        'DomainEvent',
        'CommandBase',
        'QueryBase',
        'ExceptionBase',
        'VersionConflictException',
      ]),
    );
  });
});

describe('the root barrel', () => {
  it('is exactly ./domain and ./persistence, with no name in both', () => {
    const domainNames = Object.keys(domain);
    const persistenceNames = Object.keys(persistence);
    expect(domainNames.filter((name) => persistenceNames.includes(name))).toEqual([]);
    expect([...domainNames, ...persistenceNames].sort()).toEqual(Object.keys(root).sort());
  });

  it('hands out the same binding as the subpaths, so instanceof holds across them', () => {
    for (const [name, value] of Object.entries(domain)) {
      expect(root[name as keyof typeof root], name).toBe(value);
    }
    for (const [name, value] of Object.entries(persistence)) {
      expect(root[name as keyof typeof root], name).toBe(value);
    }
  });
});

describe('package.json', () => {
  it.each([
    ['.', 'index'],
    ['./domain', 'domain'],
    ['./persistence', 'persistence'],
  ])('exports %s for types, import and require', (subpath, file) => {
    expect(PACKAGE_JSON.exports[subpath]).toEqual({
      types: `./dist/${file}.d.ts`,
      import: `./dist/${file}.js`,
      require: `./dist/${file}.js`,
    });
  });

  it('maps the subpaths for TypeScript under node resolution, which ignores exports', () => {
    expect(PACKAGE_JSON.typesVersions?.['*']).toEqual({
      domain: ['./dist/domain.d.ts'],
      persistence: ['./dist/persistence.d.ts'],
    });
  });
});
