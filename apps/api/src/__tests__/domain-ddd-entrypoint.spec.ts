/**
 * Proves `domain-loads-ddd-domain` in `.dependency-cruiser.cjs`, the rule that
 * keeps every API domain off the `@oppenheimer/backend-ddd` root (which
 * re-exports `./persistence`, and with it TypeORM). Each case is a one-import
 * fixture written under a module's `domain/` in a scratch tree inside
 * `apps/api/node_modules/.cache`, so dependency-cruiser resolves the package
 * through the real workspace link and `exports` map, exactly as `pnpm arch`
 * does. The regressions it catches: a runtime import of the root or of
 * `./persistence` passing in any module or in a nested folder, a type-only
 * import, which loads nothing, being refused, and the ledger excusing a file
 * that is not one of its cursor policies. It also runs the rule over every
 * real `src/<module>/domain`, which must find files and no violation, and
 * holds the ledger to what it says: each entry an existing file that still
 * needs the root, and imports or re-exports nothing from the root or
 * `./persistence` but the paging helpers `./domain` does not export.
 * That the bindings are the root's own is the behavioral specs beside each
 * domain (`calendar-domain.entrypoint.spec.ts`, `user-domain-entrypoint.spec.ts`).
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { cruise, type IForbiddenRuleType, type IReporterOutput } from 'dependency-cruiser';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const API_DIR = resolve(__dirname, '..', '..');
const RULE = 'domain-loads-ddd-domain';
const TS_CONFIG = join(API_DIR, 'tsconfig.json');
const ROOT = '@oppenheimer/backend-ddd';
const PAGING_ONLY_IN_ROOT = [
  'CursorCodec',
  'isPrintedTimestamptz',
  'KeysetCursor',
  'KeysetCursorPolicy',
  'keysetCursorOf',
  'listCursorOf',
];

const config = createRequire(__filename)(join(API_DIR, '.dependency-cruiser.cjs')) as {
  forbidden: IForbiddenRuleType[];
  options: Record<string, unknown>;
};
const rule = config.forbidden.find((candidate) => candidate.name === RULE);
const ledger = (rule?.from as { pathNot?: string[] } | undefined)?.pathNot ?? [];

const FIXTURES: Record<string, string> = {
  'src/calendar/domain/root-value.ts': `import { AggregateRoot } from '${ROOT}';\nexport const x = AggregateRoot;\n`,
  'src/sessions/domain/root-value.ts': `import { DomainEvent } from '${ROOT}';\nexport const x = DomainEvent;\n`,
  'src/whatsapp/domain/nested/root-value.ts': `import { ValueObject } from '${ROOT}';\nexport const x = ValueObject;\n`,
  'src/hosts/domain/persistence-value.ts': `import { OutboxService } from '${ROOT}/persistence';\nexport const x = OutboxService;\n`,
  'src/tasks/domain/host-cursor.policy.ts': `import { CursorCodec } from '${ROOT}';\nexport const x = CursorCodec;\n`,
  'src/users/domain/domain-value.ts': `import { AggregateRoot } from '${ROOT}/domain';\nexport const x = AggregateRoot;\n`,
  'src/bots/domain/root-import-type.ts': `import type { ErrorDefinition } from '${ROOT}';\nexport type X = ErrorDefinition;\n`,
  'src/inbox/domain/root-inline-type.ts': `import { type Mapper } from '${ROOT}';\nexport type X = Mapper<unknown, unknown, unknown>;\n`,
  'src/sessions/domain/session-list-cursor.policy.ts': `import { keysetCursorOf } from '${ROOT}';\nexport const x = keysetCursorOf;\n`,
};

/** The domain files under `baseDir` that the cruise read, and the ones this rule refuses. */
async function cruiseDomains(baseDir: string): Promise<{ files: string[]; refused: string[] }> {
  if (!rule) throw new Error(`${RULE} is not in .dependency-cruiser.cjs`);
  const domains = readdirSync(join(baseDir, 'src'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `src/${entry.name}/domain`)
    .filter((dir) => {
      try {
        return readdirSync(join(baseDir, dir)).length > 0;
      } catch {
        return false;
      }
    });
  const result = await cruise(
    domains,
    {
      ...config.options,
      baseDir,
      maxDepth: 1,
      tsConfig: { fileName: TS_CONFIG },
      ruleSet: { forbidden: [rule] },
      validate: true,
    },
    undefined,
    { tsConfig: extractTSConfig(TS_CONFIG) },
  );
  const { output } = result as IReporterOutput;
  if (typeof output === 'string')
    throw new Error('dependency-cruiser answered a report, not a result');
  return {
    files: output.modules
      .map((module) => module.source)
      .filter((source) => /^src\/[^/]+\/domain\//.test(source))
      .sort(),
    refused: [
      ...new Set(
        output.summary.violations
          .filter((violation) => violation.rule.name === RULE)
          .map((violation) => violation.from),
      ),
    ].sort(),
  };
}

/**
 * The names a file imports or re-exports from the ddd root or `./persistence`,
 * the two entrypoints that load TypeORM. A namespace, a side-effect import or
 * an `export *` names nothing to check, so it answers a marker that no ledger
 * entry may hold.
 */
function rootImports(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  return source.statements.flatMap((statement) => {
    const isImport = ts.isImportDeclaration(statement);
    if (!isImport && !ts.isExportDeclaration(statement)) return [];
    const specifier = statement.moduleSpecifier;
    if (!specifier || !ts.isStringLiteral(specifier)) return [];
    if (specifier.text !== ROOT && specifier.text !== `${ROOT}/persistence`) return [];
    const bindings = isImport ? statement.importClause?.namedBindings : statement.exportClause;
    if (!bindings || !(ts.isNamedImports(bindings) || ts.isNamedExports(bindings)))
      return [`<not a named list from ${specifier.text}>`];
    return bindings.elements.map((element) => (element.propertyName ?? element.name).text);
  });
}

/** The real file a ledger pattern names: `^src/x/domain/y\.ts$` → `src/x/domain/y.ts`. */
function ledgerFile(pattern: string): string {
  return pattern.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\./g, '.');
}

describe(RULE, () => {
  let scratch = '';

  beforeAll(() => {
    const cache = join(API_DIR, 'node_modules', '.cache');
    mkdirSync(cache, { recursive: true });
    scratch = mkdtempSync(join(cache, 'ddd-entrypoint-'));
    for (const [path, source] of Object.entries(FIXTURES)) {
      mkdirSync(dirname(join(scratch, path)), { recursive: true });
      writeFileSync(join(scratch, path), source);
    }
  });

  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  it('refuses a runtime import of the root or ./persistence in any domain, and allows ./domain, type-only imports and the ledger', async () => {
    const { files, refused } = await cruiseDomains(scratch);
    expect(files).toEqual(Object.keys(FIXTURES).sort());
    expect(refused).toEqual([
      'src/calendar/domain/root-value.ts',
      'src/hosts/domain/persistence-value.ts',
      'src/sessions/domain/root-value.ts',
      'src/tasks/domain/host-cursor.policy.ts',
      'src/whatsapp/domain/nested/root-value.ts',
    ]);
  });

  it('finds every real domain clean', async () => {
    const { files, refused } = await cruiseDomains(API_DIR);
    const onDisk = readdirSync(join(API_DIR, 'src'), { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(join(API_DIR, 'src', entry.name, 'domain')),
      )
      .map((entry) => entry.name)
      .sort();
    expect(onDisk.length).toBeGreaterThanOrEqual(29);
    expect([...new Set(files.map((file) => file.split('/')[1]))].sort()).toEqual(onDisk);
    expect(refused).toEqual([]);
  });

  it.each(ledger)(
    'ledger entry %s is a file that still needs the root for paging alone',
    (entry) => {
      const file = join(API_DIR, ledgerFile(entry));
      const names = rootImports(file);
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((name) => !PAGING_ONLY_IN_ROOT.includes(name))).toEqual([]);
    },
  );
});
