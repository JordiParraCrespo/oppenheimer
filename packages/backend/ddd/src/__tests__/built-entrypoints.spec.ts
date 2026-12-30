/**
 * The package's entrypoints as a consumer loads them: built with its own
 * tsconfig into a scratch package, then required and imported by name in a
 * fresh process that lists every module it loaded. The regressions it catches:
 * `./domain` or `./paging` loading TypeORM (or any package) once compiled,
 * which a walk of the source cannot prove, a missing export map entry, and a
 * subpath handing out its own copy of a class. The root and `./persistence`
 * do load TypeORM, which shows the trace can see it.
 *
 * It also type-checks consumers of the mapper contracts against the built
 * declarations, under each module resolution the workspace compiles with. The
 * regressions it catches: a repository that asks its mapper for a response
 * again, a one-sided contract that asks for the other side, and `Mapper`
 * losing a method, a generic or its default for the classes that implement it.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join, resolve } from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PACKAGE_DIR = resolve(__dirname, '..', '..');
const NAME = '@oppenheimer/backend-ddd';

let scratch = '';

/** Runs `source` in a process of its own, beside the built package; answers the JSON it printed. */
function run<T>(source: string, type: 'commonjs' | 'module' = 'commonjs'): T {
  const args = [`--input-type=${type}`, '-e', source];
  return JSON.parse(execFileSync(process.execPath, args, { cwd: scratch, encoding: 'utf8' })) as T;
}

/** The npm packages a fresh process has loaded once it required `entry`. */
function packagesLoadedBy(entry: string): string[] {
  const files = run<string[]>(
    `require('${entry}'); console.log(JSON.stringify(Object.keys(require.cache)));`,
  );
  expect(files.length).toBeGreaterThan(0);
  const built = join(scratch, 'node_modules', NAME, 'dist');
  return [
    ...new Set(
      files
        .filter((file) => !file.startsWith(built))
        .map((file) => file.replace(/^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\/.*$/, '$1')),
    ),
  ];
}

beforeAll(() => {
  mkdirSync(join(PACKAGE_DIR, 'node_modules'), { recursive: true });
  scratch = mkdtempSync(join(PACKAGE_DIR, 'node_modules', '.built-entrypoints-'));
  const target = join(scratch, 'node_modules', NAME);
  mkdirSync(target, { recursive: true });
  cpSync(join(PACKAGE_DIR, 'package.json'), join(target, 'package.json'));
  const tsc = createRequire(join(PACKAGE_DIR, 'package.json')).resolve(
    '@oppenheimer/tsconfig/tsc-native.mjs',
  );
  execFileSync(process.execPath, [tsc, '-p', 'tsconfig.json', '--outDir', join(target, 'dist')], {
    cwd: PACKAGE_DIR,
    encoding: 'utf8',
  });
}, 300_000);

afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

describe('the built entrypoints', { timeout: 60_000 }, () => {
  it.each([`${NAME}/domain`, `${NAME}/paging`])('%s loads no package at all', (entry) => {
    expect(packagesLoadedBy(entry)).toEqual([]);
  });

  it.each([NAME, `${NAME}/persistence`])('%s loads TypeORM, so the trace sees it', (entry) => {
    expect(packagesLoadedBy(entry)).toContain('typeorm');
  });

  it('hand out one binding per name, whichever is loaded first and by require or import', () => {
    const sameAsRoot = `
      const differing = [domain, paging, persistence].flatMap((entry) =>
        Object.keys(entry)
          .filter((name) => name !== 'default' && name !== 'module.exports' && entry[name] !== root[name]));
      let refused;
      try { paging.listCursorOf('a').decode('x'); } catch (error) { refused = error; }
      console.log(JSON.stringify({ differing, refusedAsRoot: refused instanceof root.ArgumentInvalidException }));`;
    const expected = { differing: [], refusedAsRoot: true };

    expect(
      run(`
        const paging = require('${NAME}/paging');
        const domain = require('${NAME}/domain');
        const persistence = require('${NAME}/persistence');
        const root = require('${NAME}');${sameAsRoot}`),
    ).toEqual(expected);
    expect(
      run(
        `
        import * as paging from '${NAME}/paging';
        import * as domain from '${NAME}/domain';
        import * as persistence from '${NAME}/persistence';
        import * as root from '${NAME}';${sameAsRoot}`,
        'module',
      ),
    ).toEqual(expected);
  });
});

const THING = `
export interface Thing { readonly id: string; name: string }
export interface ThingRow { id: string; name: string }
export interface ThingDto { name: string }
`;

/** Consumers of the mapper contracts, and the codes `tsc` must refuse each one with. */
const MAPPER_CONSUMERS: { name: string; refused: number[]; source: string }[] = [
  {
    name: 'persistence-only',
    refused: [],
    source: `
import type { PersistenceMapper } from '${NAME}/persistence';
import type { PersistenceMapper as FromRoot } from '${NAME}';
import type { Thing, ThingRow } from './thing';
export class ThingMapper implements PersistenceMapper<Thing, ThingRow> {
  toPersistence(thing: Thing): ThingRow { return { id: thing.id, name: thing.name }; }
  toDomain(row: ThingRow): Thing { return { id: row.id, name: row.name }; }
}
export const fromRoot: FromRoot<Thing, ThingRow> = new ThingMapper();
`,
  },
  {
    name: 'response-only',
    refused: [],
    source: `
import type { ResponseMapper } from '${NAME}/domain';
import type { ResponseMapper as FromRoot } from '${NAME}';
import type { Thing, ThingDto } from './thing';
export class ThingMapper implements ResponseMapper<Thing, ThingDto> {
  toResponse(thing: Thing): ThingDto { return { name: thing.name }; }
}
export const fromRoot: FromRoot<Thing, ThingDto> = new ThingMapper();
`,
  },
  {
    name: 'composed',
    refused: [],
    source: `
import type { Mapper, ResponseMapper } from '${NAME}/domain';
import type { PersistenceMapper } from '${NAME}/persistence';
import type { Thing, ThingDto, ThingRow } from './thing';
export class ThingMapper implements PersistenceMapper<Thing, ThingRow>, ResponseMapper<Thing, ThingDto> {
  toPersistence(thing: Thing): ThingRow { return { id: thing.id, name: thing.name }; }
  toDomain(row: ThingRow): Thing { return { id: row.id, name: row.name }; }
  toResponse(thing: Thing): ThingDto { return { name: thing.name }; }
}
export const whole: Mapper<Thing, ThingRow, ThingDto> = new ThingMapper();
export const persistence: PersistenceMapper<Thing, ThingRow> = whole;
export const response: ResponseMapper<Thing, ThingDto> = whole;
`,
  },
  {
    name: 'legacy',
    refused: [],
    source: `
import type { Mapper } from '${NAME}';
import type { Thing, ThingDto, ThingRow } from './thing';
interface Before<DomainEntity, DbRecord, Response = unknown> {
  toPersistence(entity: DomainEntity): DbRecord;
  toDomain(record: DbRecord): DomainEntity;
  toResponse(entity: DomainEntity): Response;
}
type Members<T> = { [K in keyof T]: T[K] };
type Same<A, B> =
  (<T>() => T extends Members<A> ? 1 : 2) extends <T>() => T extends Members<B> ? 1 : 2 ? true : false;
export const explicit: Same<Mapper<Thing, ThingRow, ThingDto>, Before<Thing, ThingRow, ThingDto>> = true;
export const defaulted: Same<Mapper<Thing, ThingRow>, Before<Thing, ThingRow>> = true;
export const told: Same<Mapper<Thing, ThingRow, ThingDto>, Before<Thing, ThingRow>> = false;

const toPersistence = (thing: Thing): ThingRow => ({ id: thing.id, name: thing.name });
const toDomain = (row: ThingRow): Thing => ({ id: row.id, name: row.name });
export class Whole implements Mapper<Thing, ThingRow, ThingDto> {
  toPersistence = toPersistence;
  toDomain = toDomain;
  toResponse(thing: Thing): ThingDto { return { name: thing.name }; }
}
export class WithoutResponse implements Omit<Mapper<Thing, ThingRow>, 'toResponse'> {
  toPersistence = toPersistence;
  toDomain = toDomain;
}
export const picked: Pick<Mapper<Thing, ThingRow>, 'toDomain' | 'toPersistence'> = new WithoutResponse();
`,
  },
  {
    name: 'repository',
    refused: [],
    source: `
import { type OutboxService, type PersistenceMapper, TypeOrmRepositoryBase } from '${NAME}/persistence';
import { AggregateRoot, type Mapper } from '${NAME}';
import type { Repository } from 'typeorm';
import type { ThingDto, ThingRow } from './thing';
export class Root extends AggregateRoot<{ name: string }> { validate(): void {} }
export class PersistenceOnly extends TypeOrmRepositoryBase<Root, ThingRow> {
  protected declare readonly repository: Repository<ThingRow>;
  protected declare readonly outbox: OutboxService;
  protected declare readonly mapper: PersistenceMapper<Root, ThingRow>;
}
export class Whole extends TypeOrmRepositoryBase<Root, ThingRow> {
  protected declare readonly repository: Repository<ThingRow>;
  protected declare readonly outbox: OutboxService;
  protected declare readonly mapper: Mapper<Root, ThingRow, ThingDto>;
}
`,
  },
  {
    name: 'persistence-without-toDomain',
    refused: [2420],
    source: `
import type { PersistenceMapper } from '${NAME}/persistence';
import type { Thing, ThingRow } from './thing';
export class ThingMapper implements PersistenceMapper<Thing, ThingRow> {
  toPersistence(thing: Thing): ThingRow { return { id: thing.id, name: thing.name }; }
}
`,
  },
  {
    name: 'response-of-another-shape',
    refused: [2416],
    source: `
import type { ResponseMapper } from '${NAME}/domain';
import type { Thing, ThingDto } from './thing';
export class ThingMapper implements ResponseMapper<Thing, ThingDto> {
  toResponse(thing: Thing): { id: string } { return { id: thing.id }; }
}
`,
  },
  {
    name: 'legacy-without-toResponse',
    refused: [2420],
    source: `
import type { Mapper } from '${NAME}';
import type { Thing, ThingRow } from './thing';
export class ThingMapper implements Mapper<Thing, ThingRow> {
  toPersistence(thing: Thing): ThingRow { return { id: thing.id, name: thing.name }; }
  toDomain(row: ThingRow): Thing { return { id: row.id, name: row.name }; }
}
`,
  },
  {
    name: 'repository-with-a-response-mapper',
    refused: [2416],
    source: `
import type { ResponseMapper } from '${NAME}/domain';
import { TypeOrmRepositoryBase } from '${NAME}/persistence';
import type { ThingDto, ThingRow } from './thing';
import type { Root } from './repository';
export abstract class ThingRepository extends TypeOrmRepositoryBase<Root, ThingRow> {
  protected declare readonly mapper: ResponseMapper<Root, ThingDto>;
}
`,
  },
];

describe('the mapper contracts, as a strict consumer compiles them', { timeout: 180_000 }, () => {
  it.each([
    [
      'node, as the API does',
      {
        module: ts.ModuleKind.CommonJS,
        moduleResolution: ts.ModuleResolutionKind.Node10,
        ignoreDeprecations: '6.0',
      },
    ],
    ['node16', { module: ts.ModuleKind.Node16, moduleResolution: ts.ModuleResolutionKind.Node16 }],
    [
      'bundler',
      { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler },
    ],
  ])('accept and refuse the right ones under %s', (_resolution, options) => {
    // A package of its own: without one, tsc takes the consumer for part of this
    // package and resolves its name to the workspace's `dist`, stale or missing.
    writeFileSync(join(scratch, 'package.json'), JSON.stringify({ name: 'mapper-consumer' }));
    writeFileSync(join(scratch, 'thing.ts'), THING);
    const files = MAPPER_CONSUMERS.map(({ name, source }) => {
      const file = join(scratch, `${name}.ts`);
      writeFileSync(file, source);
      return file;
    });
    const program = ts.createProgram(files, {
      ...options,
      target: ts.ScriptTarget.ES2022,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: ['node'],
    });
    const sources = program.getSourceFiles().map(({ fileName }) => fileName);
    expect(sources).toContain(join(scratch, 'node_modules', NAME, 'dist', 'persistence.d.ts'));
    expect(sources.filter((name) => name.startsWith(join(PACKAGE_DIR, 'dist')))).toEqual([]);

    const found = Object.fromEntries(MAPPER_CONSUMERS.map(({ name }) => [name, [] as string[]]));
    const elsewhere: string[] = [];
    for (const { file, code, messageText } of ts.getPreEmitDiagnostics(program)) {
      const text = `${code}: ${ts.flattenDiagnosticMessageText(messageText, ' ')}`;
      (found[file ? basename(file.fileName, '.ts') : ''] ?? elsewhere).push(text);
    }

    expect(elsewhere).toEqual([]);
    for (const { name, refused } of MAPPER_CONSUMERS) {
      expect(
        found[name]?.map((text) => Number.parseInt(text, 10)),
        `${name}: ${found[name]?.join(' | ')}`,
      ).toEqual(refused);
    }
  });
});
