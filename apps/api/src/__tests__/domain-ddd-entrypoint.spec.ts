/**
 * Proves `calendar-domain-loads-ddd-domain` in `.dependency-cruiser.cjs`, the
 * rule that keeps a migrated domain off the `@oppenheimer/backend-ddd` root
 * (which re-exports `./persistence`, and with it TypeORM). Each case is a
 * one-import fixture written under `src/calendar/domain/` of a scratch tree
 * inside `apps/api/node_modules/.cache`, so dependency-cruiser resolves the
 * package through the real workspace link and `exports` map, exactly as
 * `pnpm arch` does. The regressions it catches: a runtime import of the root
 * or of `./persistence` passing, or a type-only import, which loads nothing,
 * being refused. It also runs the rule over the real `src/calendar/domain`,
 * which must find files and no violation. That the bindings are the root's
 * own is `calendar/__tests__/calendar-domain.entrypoint.spec.ts`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { cruise, type IForbiddenRuleType, type IReporterOutput } from 'dependency-cruiser';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const API_DIR = resolve(__dirname, '..', '..');
const RULE = 'calendar-domain-loads-ddd-domain';
const TS_CONFIG = join(API_DIR, 'tsconfig.json');

const config = createRequire(__filename)(join(API_DIR, '.dependency-cruiser.cjs')) as {
  forbidden: IForbiddenRuleType[];
  options: Record<string, unknown>;
};
const rule = config.forbidden.find((candidate) => candidate.name === RULE);

const FIXTURES = {
  'root-value.ts': `import { AggregateRoot } from '@oppenheimer/backend-ddd';\nexport const x = AggregateRoot;\n`,
  'persistence-value.ts': `import { OutboxService } from '@oppenheimer/backend-ddd/persistence';\nexport const x = OutboxService;\n`,
  'domain-value.ts': `import { AggregateRoot } from '@oppenheimer/backend-ddd/domain';\nexport const x = AggregateRoot;\n`,
  'root-import-type.ts': `import type { ErrorDefinition } from '@oppenheimer/backend-ddd';\nexport type X = ErrorDefinition;\n`,
  'root-inline-type.ts': `import { type Mapper } from '@oppenheimer/backend-ddd';\nexport type X = Mapper<unknown, unknown, unknown>;\n`,
};

/** The files of `src/calendar/domain` under `baseDir`, and the ones this rule refuses. */
async function cruiseCalendarDomain(
  baseDir: string,
): Promise<{ files: string[]; refused: string[] }> {
  if (!rule) throw new Error(`${RULE} is not in .dependency-cruiser.cjs`);
  const result = await cruise(
    ['src/calendar/domain'],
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
  const local = output.modules.filter((module) => module.source.startsWith('src/calendar/domain/'));
  return {
    files: local.map((module) => module.source.slice('src/calendar/domain/'.length)).sort(),
    refused: [
      ...new Set(
        output.summary.violations
          .filter((violation) => violation.rule.name === RULE)
          .map((violation) => violation.from.slice('src/calendar/domain/'.length)),
      ),
    ].sort(),
  };
}

describe(RULE, () => {
  let scratch = '';

  beforeAll(() => {
    const cache = join(API_DIR, 'node_modules', '.cache');
    mkdirSync(cache, { recursive: true });
    scratch = mkdtempSync(join(cache, 'ddd-entrypoint-'));
    const domain = join(scratch, 'src', 'calendar', 'domain');
    mkdirSync(domain, { recursive: true });
    for (const [name, source] of Object.entries(FIXTURES))
      writeFileSync(join(domain, name), source);
  });

  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  it('refuses a runtime import of the root or ./persistence, and allows ./domain and type-only imports', async () => {
    const { files, refused } = await cruiseCalendarDomain(scratch);
    expect(files).toEqual(Object.keys(FIXTURES).sort());
    expect(refused).toEqual(['persistence-value.ts', 'root-value.ts']);
  });

  it('finds the real calendar domain clean', async () => {
    const { files, refused } = await cruiseCalendarDomain(API_DIR);
    expect(files).toContain('calendar-event.entity.ts');
    expect(files).toContain('calendar-connection.entity.ts');
    expect(refused).toEqual([]);
  });
});
