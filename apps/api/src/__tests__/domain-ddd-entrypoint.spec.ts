/**
 * Proves `domain-loads-ddd-domain` in `.dependency-cruiser.cjs`, the rule that
 * keeps every API domain off the `@oppenheimer/backend-ddd` root (which
 * re-exports `./persistence`, and with it TypeORM). Each case is a one-import
 * fixture written under a module's `domain/` in a scratch tree inside
 * `apps/api/node_modules/.cache`, so dependency-cruiser resolves the package
 * through the real workspace link and `exports` map, exactly as `pnpm arch`
 * does. The regressions it catches: a runtime import of the root or of
 * `./persistence` passing in any module or in a nested folder, a type-only
 * import, which loads nothing, or the cursor contract in `./paging` being
 * refused, and a cursor policy being let back onto the root by its name. It
 * also runs the rule over every real `domain/` of a module, which must find
 * files and no violation, and loads every cursor policy, compiled, in a
 * process of its own: the rule reads one import deep, and only the loaded
 * modules show that nothing further down brings TypeORM or Nest.
 * That the bindings are the root's own is the behavioral specs beside each
 * domain (`calendar-domain.entrypoint.spec.ts`, `user-domain-entrypoint.spec.ts`).
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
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
import { MODULE, moduleOf, modulesIn } from './api-modules.spec-support';

const API_DIR = resolve(__dirname, '..', '..');
const RULE = 'domain-loads-ddd-domain';
const TS_CONFIG = join(API_DIR, 'tsconfig.json');
const ROOT = '@oppenheimer/backend-ddd';

const config = createRequire(__filename)(join(API_DIR, '.dependency-cruiser.cjs')) as {
  forbidden: IForbiddenRuleType[];
  options: Record<string, unknown>;
};
const rule = config.forbidden.find((candidate) => candidate.name === RULE);

/** The policies built on the package's cursor contract. */
const CURSOR_POLICIES = globSync('src/**/domain/**/*-cursor.policy.ts', { cwd: API_DIR })
  .filter((file) => readFileSync(join(API_DIR, file), 'utf8').includes(`'${ROOT}`))
  .sort();

const FIXTURES: Record<string, string> = {
  'src/calendar/domain/root-value.ts': `import { AggregateRoot } from '${ROOT}';\nexport const x = AggregateRoot;\n`,
  'src/sessions/domain/root-value.ts': `import { DomainEvent } from '${ROOT}';\nexport const x = DomainEvent;\n`,
  'src/whatsapp/domain/nested/root-value.ts': `import { ValueObject } from '${ROOT}';\nexport const x = ValueObject;\n`,
  'src/shop/modules/cart/domain/root-value.ts': `import { AggregateRoot } from '${ROOT}';\nexport const x = AggregateRoot;\n`,
  'src/hosts/domain/persistence-value.ts': `import { OutboxService } from '${ROOT}/persistence';\nexport const x = OutboxService;\n`,
  'src/tasks/domain/persistence-cursor.policy.ts': `import { CursorCodec } from '${ROOT}/persistence';\nexport const x = CursorCodec;\n`,
  'src/users/domain/domain-value.ts': `import { AggregateRoot } from '${ROOT}/domain';\nexport const x = AggregateRoot;\n`,
  'src/bots/domain/root-import-type.ts': `import type { ErrorDefinition } from '${ROOT}';\nexport type X = ErrorDefinition;\n`,
  'src/inbox/domain/root-inline-type.ts': `import { type Mapper } from '${ROOT}';\nexport type X = Mapper<unknown, unknown, unknown>;\n`,
  'src/sessions/domain/session-list-cursor.policy.ts': `import { keysetCursorOf } from '${ROOT}';\nexport const x = keysetCursorOf;\n`,
  'src/mail/domain/paging-value.ts': `import { listCursorOf } from '${ROOT}/paging';\nexport const x = listCursorOf;\n`,
};

/** The modules under `baseDir` that have a domain, each by its path in `src/`. */
const modulesWithDomain = (baseDir: string) =>
  modulesIn(join(baseDir, 'src')).filter((module) =>
    existsSync(join(baseDir, 'src', module, 'domain')),
  );

/** The domain files under `baseDir` that the cruise read, and the ones this rule refuses. */
async function cruiseDomains(baseDir: string): Promise<{ files: string[]; refused: string[] }> {
  if (!rule) throw new Error(`${RULE} is not in .dependency-cruiser.cjs`);
  const result = await cruise(
    modulesWithDomain(baseDir).map((module) => `src/${module}/domain`),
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
      .filter((source) => source.startsWith(`src/${moduleOf(source)}/domain/`))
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

/** Compiles `entry` and its relative imports to CommonJS under `outDir`; answers the entry's file. */
function compile(entry: string, outDir: string): string {
  const target = join(outDir, entry.replace(/\.ts$/, '.js'));
  if (existsSync(target)) return target;
  const { outputText } = ts.transpileModule(readFileSync(join(API_DIR, entry), 'utf8'), {
    fileName: entry,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, outputText);
  for (const [, specifier] of outputText.matchAll(/require\("(\.[^"]+)"\)/g)) {
    compile(join(dirname(entry), `${specifier}.ts`), outDir);
  }
  return target;
}

/** Every file a fresh Node process has loaded once it required `target`. */
function modulesLoadedBy(target: string): string[] {
  const source =
    'require(process.argv[1]); console.log(JSON.stringify(Object.keys(require.cache)));';
  return JSON.parse(
    execFileSync(process.execPath, ['-e', source, target], { cwd: API_DIR, encoding: 'utf8' }),
  ) as string[];
}

const PERSISTENCE =
  /\/node_modules\/(?:typeorm|@nestjs|pg)\/|\/backend\/ddd\/dist\/(?:index|persistence)\.js$/;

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

  it('refuses a runtime import of the root or ./persistence in any domain, and allows ./domain, ./paging and type-only imports', async () => {
    const { files, refused } = await cruiseDomains(scratch);
    expect(files).toEqual(Object.keys(FIXTURES).sort());
    expect(refused).toEqual([
      'src/calendar/domain/root-value.ts',
      'src/hosts/domain/persistence-value.ts',
      'src/sessions/domain/root-value.ts',
      'src/sessions/domain/session-list-cursor.policy.ts',
      'src/shop/modules/cart/domain/root-value.ts',
      'src/tasks/domain/persistence-cursor.policy.ts',
      'src/whatsapp/domain/nested/root-value.ts',
    ]);
  });

  it('finds every real domain clean', { timeout: 60_000 }, async () => {
    const { files, refused } = await cruiseDomains(API_DIR);
    const onDisk = modulesWithDomain(API_DIR);
    expect(onDisk.length).toBeGreaterThanOrEqual(29);
    expect([...new Set(files.map(moduleOf))].sort()).toEqual(onDisk.sort());
    expect(refused).toEqual([]);
    // It reads every domain there is. Beside the other jobs of `pnpm ci:local`
    // that has taken longer than the five seconds a case gets.
  }, 60_000);

  it('excuses no file by name', () => {
    expect(rule?.from).toEqual({ path: `^src/${MODULE}/domain/` });
  });

  it('finds the cursor policies built on the package', () => {
    expect(CURSOR_POLICIES.length).toBeGreaterThanOrEqual(9);
  });

  it.each(CURSOR_POLICIES)('%s loads neither TypeORM nor Nest', { timeout: 60_000 }, (policy) => {
    const loaded = modulesLoadedBy(compile(policy, scratch));
    expect(loaded.some((file) => file.includes('/backend/ddd/dist/paging'))).toBe(true);
    expect(loaded.filter((file) => PERSISTENCE.test(file)).slice(0, 5)).toEqual([]);
  });

  it('sees TypeORM behind a policy that loads the root', { timeout: 60_000 }, () => {
    const target = join(scratch, 'root-policy.js');
    writeFileSync(target, `require('${ROOT}');\n`);
    expect(modulesLoadedBy(target).filter((file) => PERSISTENCE.test(file))).not.toEqual([]);
  });
});
