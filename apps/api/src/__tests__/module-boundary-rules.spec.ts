/**
 * Proves the rules in `.dependency-cruiser.cjs` that hold module boundaries,
 * each on files that break it and files that may not be refused, written into a
 * scratch tree and cruised with the real rule and options. The regressions: a
 * rule whose path stops matching passes everything in silence, and one that
 * matches too much sends people to its ledger.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { cruise, type IForbiddenRuleType, type IReporterOutput } from 'dependency-cruiser';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const API_DIR = resolve(__dirname, '..', '..');
const TS_CONFIG = join(API_DIR, 'tsconfig.json');

const config = createRequire(__filename)(join(API_DIR, '.dependency-cruiser.cjs')) as {
  forbidden: IForbiddenRuleType[];
  options: Record<string, unknown>;
};

/** What the fixtures import; none of it breaks a rule by itself. */
const TARGETS: Record<string, string> = {
  'src/mail/mail.module.ts': 'export class MailModule {}\n',
  'src/mail/mail.di-tokens.ts': "export const MAIL = Symbol('MAIL');\n",
  'src/mail/database/mail.orm-entity.ts': 'export class MailOrmEntity {}\n',
  'src/config/env.ts': 'export const env = {};\n',
};

const ormEntity = (path: string) =>
  `import type { MailOrmEntity } from '${path}';\nexport type X = MailOrmEntity;\n`;
const typeorm = "import { IsNull } from 'typeorm';\nexport const x = IsNull;\n";
const injectRepository =
  "import { InjectRepository } from '@nestjs/typeorm';\nexport const x = InjectRepository;\n";
const mailModule = (path: string) =>
  `import { MailModule } from '${path}';\nexport const x = MailModule;\n`;

const CASES: { rule: string; refused: Record<string, string>; allowed: Record<string, string> }[] =
  [
    {
      rule: 'orm-entity-stays-in-database',
      refused: {
        'src/slack/application/account.resolver.ts': ormEntity(
          '../../mail/database/mail.orm-entity',
        ),
        'src/mail/application/own.resolver.ts': ormEntity('../database/mail.orm-entity'),
        'src/slack/guards/account.guard.ts': ormEntity('../../mail/database/mail.orm-entity'),
        'src/slack/interceptors/account.interceptor.ts': ormEntity(
          '../../mail/database/mail.orm-entity',
        ),
        'src/slack/queries/find-account/find-account.query-handler.ts': ormEntity(
          '../../../mail/database/mail.orm-entity',
        ),
        'src/slack/application/__tests__/account.resolver.spec.ts': ormEntity(
          '../../../mail/database/mail.orm-entity',
        ),
      },
      allowed: {
        'src/slack/database/account.repository.ts': ormEntity(
          '../../mail/database/mail.orm-entity',
        ),
        'src/mail/mail.mapper.ts': ormEntity('./database/mail.orm-entity'),
      },
    },
    {
      rule: 'typeorm-stays-in-the-adapters',
      refused: {
        'src/authz/application/scope.resolver.ts': injectRepository,
        'src/authz/application/principal-residency.policy.ts': typeorm,
        'src/slack/guards/account.guard.ts': typeorm,
        'src/slack/interceptors/account.interceptor.ts': injectRepository,
      },
      allowed: {
        'src/authz/database/principal.repository.ts': typeorm,
        'src/slack/slack.module.ts': injectRepository,
      },
    },
    {
      rule: 'only-wiring-imports-a-module',
      refused: {
        'src/slack/application/account.resolver.ts': mailModule('../../mail/mail.module'),
        'src/slack/infrastructure/account.adapter.ts':
          "import type { MailModule } from '../../mail/mail.module';\nexport type X = MailModule;\n",
        'src/slack/commands/connect/connect.command-handler.ts': mailModule(
          '../../../mail/mail.module',
        ),
      },
      allowed: {
        'src/slack/slack.module.ts': mailModule('../mail/mail.module'),
        'src/app.module.ts': mailModule('./mail/mail.module'),
        'src/slack/__tests__/slack.integration.spec.ts': mailModule('../../mail/mail.module'),
        'src/slack/application/token.resolver.ts':
          "import { MAIL } from '../../mail/mail.di-tokens';\nexport const x = MAIL;\n",
      },
    },
    {
      rule: 'config-imports-no-module',
      refused: {
        'src/config/mail.config.ts':
          "import { MAIL } from '../mail/mail.di-tokens';\nexport const x = MAIL;\n",
        'src/config/typed.config.ts': `import type { MailModule } from '../mail/mail.module';\nexport type X = MailModule;\n`,
      },
      allowed: {
        'src/config/app.config.ts': "import { env } from './env';\nexport const x = env;\n",
        'src/config/__tests__/app.config.spec.ts': mailModule('../../mail/mail.module'),
      },
    },
  ];

describe.each(CASES)('$rule', ({ rule: name, refused, allowed }) => {
  let scratch = '';

  beforeAll(() => {
    // Inside the API, so `typeorm` resolves through its own node_modules.
    const cache = join(API_DIR, 'node_modules', '.cache');
    mkdirSync(cache, { recursive: true });
    scratch = mkdtempSync(join(cache, 'module-boundary-'));
    for (const [path, source] of Object.entries({ ...TARGETS, ...refused, ...allowed })) {
      mkdirSync(dirname(join(scratch, path)), { recursive: true });
      writeFileSync(join(scratch, path), source);
    }
  });

  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  it('refuses what crosses the boundary and nothing else', async () => {
    const rule = config.forbidden.find((candidate) => candidate.name === name);
    if (!rule) throw new Error(`${name} is not in .dependency-cruiser.cjs`);
    const { output } = (await cruise(
      ['src'],
      {
        ...config.options,
        baseDir: scratch,
        tsConfig: { fileName: TS_CONFIG },
        ruleSet: { forbidden: [rule] },
        validate: true,
      },
      undefined,
      { tsConfig: extractTSConfig(TS_CONFIG) },
    )) as IReporterOutput;
    if (typeof output === 'string') throw new Error('dependency-cruiser answered a report');

    const cruised = output.modules.map((module) => module.source);
    expect(cruised).toEqual(
      expect.arrayContaining([...Object.keys(refused), ...Object.keys(allowed)]),
    );
    expect(output.summary.violations.map((violation) => violation.from).sort()).toEqual(
      Object.keys(refused).sort(),
    );
  });
});
