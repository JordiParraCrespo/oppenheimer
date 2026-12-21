/**
 * Proves the calendar's domain layer loads on its own: every runtime import
 * under `calendar/domain`, followed through its relative imports, is a `node:`
 * built-in, `@oppenheimer/backend-ddd/domain` (the pure building blocks, no
 * Nest and no TypeORM) or the `@oppenheimer/shared` catalog of limits. The
 * regression it catches is an import from the `@oppenheimer/backend-ddd` root,
 * which drags TypeORM in with `AggregateRoot`. It also proves the entities and
 * the errors they throw are the very classes the ddd root exports, so
 * `instanceof` and the exception filter's mapping hold whichever entrypoint
 * the rest of the module imports from.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import * as dddRoot from '@oppenheimer/backend-ddd';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { CalendarConnectionEntity } from '../domain/calendar-connection.entity';
import { CalendarEventEntity } from '../domain/calendar-event.entity';

const DOMAIN_DIR = resolve(__dirname, '..', 'domain');
const ALLOWED_PACKAGES = ['@oppenheimer/backend-ddd/domain', '@oppenheimer/shared'];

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

/** The packages a module pulls in at runtime, following its relative imports through the source. */
function runtimePackagesOf(entry: string): string[] {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const specifier of runtimeSpecifiers(file)) {
      if (specifier.startsWith('.')) visit(`${resolve(dirname(file), specifier)}.ts`);
      else if (!specifier.startsWith('node:')) packages.add(specifier);
    }
  };
  visit(entry);
  return [...packages];
}

const domainSources = readdirSync(DOMAIN_DIR)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => [name, join(DOMAIN_DIR, name)] as const);

const EVENT = {
  organizationId: 'org-1',
  title: 'Dentist',
  notes: '',
  date: '2030-03-30',
  allDay: false,
  startTime: '09:00',
  endTime: '10:00',
  busy: true,
  createdByUserId: 'user-1',
};

describe('the calendar domain layer', () => {
  it('is read from every file under calendar/domain', () => {
    expect(domainSources.map(([name]) => name).sort()).toEqual([
      'calendar-accounts.policy.ts',
      'calendar-connection.entity.ts',
      'calendar-event-dedupe.policy.ts',
      'calendar-event.entity.ts',
      'calendar-range.policy.ts',
      'calendar.errors.ts',
    ]);
  });

  it.each(domainSources)(
    '%s loads no package but @oppenheimer/backend-ddd/domain and @oppenheimer/shared',
    (_name, file) => {
      expect(runtimePackagesOf(file).filter((name) => !ALLOWED_PACKAGES.includes(name))).toEqual(
        [],
      );
    },
  );

  it('is read by a walk that does see the ddd root where it is loaded', () => {
    expect(runtimePackagesOf(resolve(__dirname, '..', 'calendar-event.mapper.ts'))).not.toEqual([]);
  });

  it('builds aggregates that are the ddd root’s own AggregateRoot', () => {
    const event = CalendarEventEntity.createNew({ ...EVENT });
    const connection = CalendarConnectionEntity.connect({
      organizationId: 'org-1',
      userId: 'user-1',
      accountEmail: 'a@example.com',
      accountSubject: 'sub-1',
      colorIndex: 0,
      refreshTokenSealed: Buffer.from('sealed'),
      scopes: [],
    });
    expect(event).toBeInstanceOf(dddRoot.AggregateRoot);
    expect(event).toBeInstanceOf(dddRoot.Entity);
    expect(connection).toBeInstanceOf(dddRoot.AggregateRoot);
  });

  it('throws the exception classes the ddd root exports', () => {
    expect(() => CalendarEventEntity.createNew({ ...EVENT, endTime: '08:00' })).toThrow(
      dddRoot.ArgumentInvalidException,
    );
    expect(() =>
      CalendarConnectionEntity.connect({
        organizationId: 'org-1',
        userId: 'user-1',
        accountEmail: 'a@example.com',
        accountSubject: 'sub-1',
        colorIndex: 99,
        refreshTokenSealed: Buffer.from('sealed'),
        scopes: [],
      }),
    ).toThrow(dddRoot.ArgumentOutOfRangeException);
  });
});
