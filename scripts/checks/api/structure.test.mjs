/**
 * The module contract, tested against trees built for the purpose.
 *
 * Running the checker over the repository only says whether the repository
 * conforms today. It cannot tell a reworded message from a paid-off violation,
 * and it can never exercise a rule nothing currently breaks. These fixtures
 * pin the `kind` each breach reports, which is what the ledger keys on — so a
 * rename here is a visible, deliberate change rather than a silent one.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cruise } from 'dependency-cruiser';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import { Checkout } from '../../lib/checkout.mjs';
import { ApiStructure } from './structure.mjs';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Build a `src` tree from a {path: contents} map and check it. */
function check(files, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-contract-'));
  roots.push(root);
  const src = join(root, 'src');
  for (const [path, contents] of Object.entries(files)) {
    const full = join(src, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, contents ?? '');
  }
  return resultOf(root, options);
}

/** What the check says of the `src` in `root`, with nothing owed unless a case says so. */
function resultOf(root, { ledger = [], clockReads = {} } = {}) {
  const structure = new ApiStructure(new Checkout(root));
  Object.assign(structure, { src: 'src', debt: ledger, clockReads });
  const outstanding = structure.breaches();
  return { outstanding, modules: structure.tree.modules };
}

const kinds = (result) => result.outstanding.map((e) => e.kind).sort();

/** A module that satisfies the contract, used as the base for the breaches. */
const CONFORMING = {
  'widget/widget.module.ts': 'export class WidgetModule {}',
  'widget/widget.di-tokens.ts': "export const WIDGET_REPOSITORY = Symbol('WIDGET_REPOSITORY');",
  'widget/domain/widget.entity.ts': 'export class WidgetEntity {}',
  'widget/domain/widget.errors.ts': 'export const WidgetErrors = {};',
  'widget/domain/value-objects/size.value-object.ts': 'export class Size {}',
  'widget/domain/events/widget-created.domain-event.ts': 'export class WidgetCreated {}',
  'widget/database/widget.orm-entity.ts': 'export class WidgetOrmEntity {}',
  'widget/database/widget.repository.port.ts': 'export interface WidgetRepositoryPort {}',
  'widget/database/widget.repository.ts': 'export class WidgetRepository {}',
  'widget/database/widget.mapper.ts': 'export class WidgetMapper {}',
  'widget/dtos/widget.response.dto.ts': 'export class WidgetResponseDto {}',
  'widget/dtos/widget-response.mapper.ts': 'export class WidgetResponseMapper {}',
  'widget/commands/create-widget/create-widget.command.ts': 'export class CreateWidgetCommand {}',
  'widget/commands/create-widget/create-widget.command-handler.ts':
    'export class CreateWidgetCommandHandler {}',
  'widget/commands/create-widget/create-widget.http.controller.ts': '@Post()\nexport class C {}',
  'widget/commands/create-widget/create-widget.request.dto.ts': 'export class Dto {}',
  'widget/commands/create-widget/__tests__/create-widget.command-handler.spec.ts': '',
  'widget/queries/find-widgets/find-widgets.query.ts': 'export class FindWidgetsQuery {}',
  'widget/queries/find-widgets/find-widgets.query-handler.ts': 'export class Handler {}',
  'widget/queries/find-widgets/find-widgets.http.controller.ts': '  @Get()\nexport class C {}',
};

test('a module that follows the contract reports nothing', () => {
  const result = check(CONFORMING);
  assert.deepEqual(result.outstanding, []);
  assert.deepEqual(result.modules, ['src/widget']);
});

test('a module with no aggregate needs no domain/ or database/', () => {
  // The "no empty directories" half of the contract: a façade over an external
  // system is complete without the layers it has nothing to put in.
  const result = check({
    'gateway/gateway.module.ts': 'export class GatewayModule {}',
    'gateway/gateway.di-tokens.ts': "export const G = Symbol('G');",
    'gateway/infrastructure/gateway.port.ts': 'export interface GatewayPort {}',
    'gateway/infrastructure/remote.gateway.ts': 'export class RemoteGateway {}',
    'gateway/commands/sync/sync.command.ts': 'export class SyncCommand {}',
    'gateway/commands/sync/sync.command-handler.ts': 'export class SyncCommandHandler {}',
  });
  assert.deepEqual(result.outstanding, []);
});

/** The same files, as a module inside another one. */
const INSIDE = {
  'gallery/gallery.module.ts': 'export class GalleryModule {}',
  ...Object.fromEntries(
    Object.entries(CONFORMING).map(([path, text]) => [`gallery/modules/${path}`, text]),
  ),
};

test('a module inside another is held to the same contract, by its own path', () => {
  assert.deepEqual(check(INSIDE).outstanding, []);
  assert.deepEqual(check(INSIDE).modules, ['src/gallery', 'src/gallery/modules/widget']);
  const breaches = [
    ['widget.service.ts', '', 'service-at-module-root'],
    ['widget.resource.ts', '@Get()\nexport const R = {};', 'route-outside-slice'],
    ['services/widget.ts', '', 'dissolved-directory'],
  ];
  for (const [file, text, kind] of breaches) {
    const [found, ...more] = check({
      ...INSIDE,
      [`gallery/modules/widget/${file}`]: text,
    }).outstanding;
    assert.equal(found.kind, kind);
    assert.ok(found.path.startsWith('src/gallery/modules/widget/'), found.path);
    // The module around it has nothing to say of it.
    assert.deepEqual(more, []);
  }
});

test('modules/ holds modules, and is one level deep', () => {
  const [wiring] = Object.keys(INSIDE);
  const holding = (files) => kinds(check({ [wiring]: INSIDE[wiring], ...files }));
  assert.deepEqual(holding({ 'gallery/modules/widget/domain/widget.entity.ts': '' }), [
    'no-module-file',
  ]);
  assert.deepEqual(kinds(check({ ...INSIDE, 'gallery/modules/widget.policy.ts': '@Get()' })), [
    'loose-file-among-modules',
  ]);
  assert.deepEqual(
    kinds(check({ ...INSIDE, 'gallery/modules/widget/modules/cog/cog.ts': '@Get()' })),
    ['module-too-deep'],
  );
  // So a folder that is no layer is not sent into a `modules/` that the next run refuses.
  const advice = (files) =>
    check(files)
      .outstanding.map(({ says }) => says)
      .join();
  assert.match(advice({ ...CONFORMING, 'widget/cogs/cog.ts': '' }), /smaller modules in modules\//);
  assert.doesNotMatch(
    advice({ ...INSIDE, 'gallery/modules/widget/cogs/cog.ts': '' }),
    /smaller modules/,
  );
  assert.deepEqual(kinds(check({ ...CONFORMING, 'widget/domain/modules/cog/cog.entity.ts': '' })), [
    'layer-too-deep',
  ]);
});

test('the dissolved buckets each report their own kind', () => {
  for (const bucket of ['services', 'entities', 'utils', 'common', 'types', 'controllers']) {
    const result = check({ ...CONFORMING, [`widget/${bucket}/thing.ts`]: '' });
    assert.deepEqual(kinds(result), ['dissolved-directory'], bucket);
  }
});

test('a service, a controller or a plural mappers file at a module root is named as such', () => {
  for (const [file, kind] of [
    ['widget/widget.service.ts', 'service-at-module-root'],
    ['widget/widget.controller.ts', 'controller-at-module-root'],
    ['widget/widget.mappers.ts', 'plural-mappers-file'],
  ]) {
    assert.deepEqual(kinds(check({ ...CONFORMING, [file]: 'class C {}' })), [kind], file);
  }
});

test('a route outside a use-case controller is reported, a probe is not', () => {
  assert.deepEqual(
    kinds(check({ ...CONFORMING, 'widget/widget.resource.ts': '@Get()\nexport const R = {};' })),
    ['route-outside-slice'],
  );
  // `/health` and `/ready` are not use cases and do not owe a slice.
  assert.deepEqual(
    check({
      'health/health.module.ts': 'export class HealthModule {}',
      'health/probes/health.probe.controller.ts': '  @Get()\nexport class HealthProbe {}',
      'health/probes/redis.indicator.ts': 'export class RedisIndicator {}',
    }).outstanding,
    [],
  );
});

/** A list controller: `decorators` above the method, and a sibling route above it when `prior`. */
const listController = (decorators, prior = '') => `@Controller('widgets')
export class FindWidgetsHttpController {
${prior}  @Get()
  @Version('1')
  @ApiQuery({
    name: 'q',
    required: false,
  })
${decorators}
  async list(): Promise<WidgetResponseDto[]> {
    return [];
  }
}
`;
const LIST_PATH = 'widget/queries/find-widgets/find-widgets.http.controller.ts';

// The Analytics sessions table drew a pager over a list the API sent whole and
// capped at 500; nothing failed. A list route pages, or says why it cannot grow.
test('a GET answering a bare array says what keeps it small, or it is reported', () => {
  const bare = '  @ApiResponse({ status: 200, type: [WidgetResponseDto] })';
  assert.deepEqual(kinds(check({ ...CONFORMING, [LIST_PATH]: listController(bare) })), [
    'list-route-unbounded',
  ]);
  // `@ApiOkResponse` is the same declaration.
  assert.deepEqual(
    kinds(
      check({
        ...CONFORMING,
        [LIST_PATH]: listController('  @ApiOkResponse({ type: [WidgetResponseDto] })'),
      }),
    ),
    ['list-route-unbounded'],
  );
  // Every way Nest declares an array, the decorator's layout aside. The first
  // version matched `type: [` on the decorator's first line only, and five
  // capped routes answering `isArray: true` went through it.
  for (const shape of [
    '  @ApiResponse({ status: 200, type: WidgetResponseDto, isArray: true })',
    '  @ApiOkResponse({\n    description: "Widgets",\n    type: [WidgetResponseDto],\n  })',
    "  @ApiResponse({ status: 200, schema: { type: 'array' } })",
    '  @ApiResponse({ status: 200, links: { a: {} }, type: [WidgetResponseDto] })',
  ]) {
    assert.deepEqual(
      kinds(check({ ...CONFORMING, [LIST_PATH]: listController(shape) })),
      ['list-route-unbounded'],
      shape,
    );
  }
  // The response may sit above `@Get` and a multi-line decorator.
  const above = `@Controller('widgets')
export class FindWidgetsHttpController {
  @ApiResponse({ status: 200, type: [WidgetResponseDto] })
  @ApiQuery({
    name: 'q',
  })
  @Get()
  list() {
    return [];
  }
}
`;
  assert.deepEqual(kinds(check({ ...CONFORMING, [LIST_PATH]: above })), ['list-route-unbounded']);
  // The note may sit anywhere among the route's decorators, above an object one included.
  assert.deepEqual(
    check({
      ...CONFORMING,
      [LIST_PATH]:
        listController(`  // Bounded: one row per connected account, at most five (WIDGET_ACCOUNTS_MAX)
${bare}`),
    }).outstanding,
    [],
  );
  // A note that names no reason is not a reason.
  assert.deepEqual(
    kinds(
      check({
        ...CONFORMING,
        [LIST_PATH]: listController(`  // Bounded: small
${bare}`),
      }),
    ),
    ['list-route-unbounded'],
  );
  // A note on the route above does not cover this one.
  const prior = `  // Bounded: the catalog in code, WIDGET_KINDS (four entries)
  @Get('kinds')
  @ApiResponse({ status: 200, type: [WidgetKindResponseDto] })
  kinds() {
    return [];
  }

`;
  assert.deepEqual(kinds(check({ ...CONFORMING, [LIST_PATH]: listController(bare, prior) })), [
    'list-route-unbounded',
  ]);
});

test('a paged list route, and a write answering an array, are not list routes', () => {
  assert.deepEqual(
    check({
      ...CONFORMING,
      [LIST_PATH]: listController(
        '  @ApiResponse({ status: 200, type: PaginatedWidgetsResponseDto })',
      ),
      'widget/commands/create-widget/create-widget.http.controller.ts':
        '  @Post()\n  @ApiResponse({ status: 200, type: [WidgetResponseDto] })\n  create() {}\n',
    }).outstanding,
    [],
  );
});

test('a slice is named after itself, and its message and handler come as a pair', () => {
  const base = { ...CONFORMING };
  delete base['widget/commands/create-widget/create-widget.command-handler.ts'];
  assert.deepEqual(kinds(check(base)), ['message-without-handler']);

  // A valid suffix on the wrong stem: the slice is `create-widget`, so
  // `create-thing.command.ts` is a file that belongs to no slice at all.
  const renamed = { ...CONFORMING };
  delete renamed['widget/commands/create-widget/create-widget.command.ts'];
  renamed['widget/commands/create-widget/create-thing.command.ts'] = '';
  assert.ok(kinds(check(renamed)).includes('file-not-named-after-slice'));

  const unasked = { ...CONFORMING };
  delete unasked['widget/commands/create-widget/create-widget.command.ts'];
  assert.deepEqual(kinds(check(unasked)), ['handler-without-message']);
});

test('what is out of place in commands/ is reported by its kind', () => {
  for (const [path, kind] of [
    ['widget/commands/create.command.ts', 'loose-file-in-slice-root'],
    ['widget/commands/dropWidget/dropWidget.command-handler.ts', 'slice-name-not-kebab'],
    ['widget/commands/create-widget/helpers/size.ts', 'slice-not-flat'],
    ['widget/commands/create-widget/__tests__/size.ts', 'file-name-not-admitted'],
    ['widget/commands/drop-widget/drop-widget.request.dto.ts', 'unreachable-slice'],
  ]) {
    assert.ok(kinds(check({ ...CONFORMING, [path]: '' })).includes(kind), path);
  }
});

test('a directory holds one module', () => {
  assert.deepEqual(kinds(check({ ...CONFORMING, 'widget/extra.module.ts': '' })), [
    'multiple-module-files',
  ]);
});

test('a controller has the words of its slice in its name, and may have its module’s too', () => {
  const named = (name, slice = 'find-widgets') =>
    kinds(
      check({
        ...CONFORMING,
        [`widget/queries/${slice}/${slice}.http.controller.ts`]: `export class WidgetParser {}
@Controller('widgets')
@ApiTags('Widgets')
export class ${name} {}`,
      }),
    );
  assert.deepEqual(named('ListHttpController'), ['controller-not-named-after-slice']);
  assert.deepEqual(named('FindWidgetsController'), ['controller-not-named-after-slice']);
  assert.deepEqual(named('FindWidgetsHttpController'), []);
  assert.deepEqual(named('FindWidgetCatalogHttpController', 'find-catalog'), []);
});

test('a command handler is not called .service.ts', () => {
  const swapped = { ...CONFORMING };
  delete swapped['widget/commands/create-widget/create-widget.command-handler.ts'];
  swapped['widget/commands/create-widget/create-widget.service.ts'] = '';
  assert.ok(kinds(check(swapped)).includes('file-not-in-slice-contract'));
});

test('an empty directory is a placeholder, not a layer', () => {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-contract-'));
  roots.push(root);
  const src = join(root, 'src');
  for (const [path, contents] of Object.entries(CONFORMING)) {
    const full = join(src, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, contents ?? '');
  }
  const empty = ['widget/application', 'widget/commands/drop-widget', 'widget/modules'];
  for (const folder of empty) mkdirSync(join(src, folder), { recursive: true });
  const { outstanding } = resultOf(root);
  assert.deepEqual(
    outstanding.map(({ kind, path }) => [kind, path]),
    empty.map((folder) => ['empty-directory', `src/${folder}`]),
  );
});

test("a module's own __tests__/ admits a spec helper, a layer's does not", () => {
  assert.deepEqual(
    kinds(check({ ...CONFORMING, 'widget/__tests__/widget-sockets.spec-support.ts': '' })),
    [],
  );
  assert.deepEqual(
    kinds(check({ ...CONFORMING, 'widget/domain/__tests__/widget.spec-support.ts': '' })),
    ['file-name-not-admitted'],
  );
});

test('a file the layer does not admit reports its kind, wherever it is', () => {
  assert.deepEqual(kinds(check({ ...CONFORMING, 'widget/domain/widget.repository.ts': '' })), [
    'file-name-not-admitted',
  ]);
  assert.deepEqual(kinds(check({ ...CONFORMING, 'widget/dtos/widget.request.dto.ts': '' })), [
    'file-name-not-admitted',
  ]);
});

test('domain/ and application/ sort files into folders by capability, one level deep', () => {
  assert.deepEqual(
    check({
      ...CONFORMING,
      'widget/domain/follow-ups/widget-reminder.entity.ts': '',
      'widget/domain/places/municipalities.data.ts': '',
      'widget/application/follow-ups/widget-reminder.resolver.ts': '',
      'widget/application/follow-ups/widget-reminder.port.ts': '',
    }).outstanding,
    [],
  );
  for (const [file, kind] of [
    ['widget/domain/follow-ups/widget-reminder.resolver.ts', 'file-name-not-admitted'],
    ['widget/application/follow-ups/widget-reminder.entity.ts', 'file-name-not-admitted'],
    ['widget/application/follow-ups/index.ts', 'barrel-file'],
    ['widget/domain/follow-ups/late/widget-late.policy.ts', 'layer-too-deep'],
    ['widget/domain/followUps/widget-reminder.policy.ts', 'layer-dir-not-admitted'],
    // A bucket, or another layer, is not a capability.
    ['widget/application/helpers/widget.policy.ts', 'layer-dir-not-admitted'],
    ['widget/application/domain/widget.policy.ts', 'layer-dir-not-admitted'],
    // Nor is a name another layer keeps: the prompt-string check skips every prompts/.
    ['widget/application/prompts/widget.policy.ts', 'layer-dir-not-admitted'],
    ['widget/application/events/widget.policy.ts', 'layer-dir-not-admitted'],
    ['widget/domain/event-handlers/widget.policy.ts', 'layer-dir-not-admitted'],
    // Only the two layers that grow by capability are grouped.
    ['widget/database/follow-ups/widget-reminder.repository.ts', 'layer-dir-not-admitted'],
  ]) {
    assert.deepEqual(kinds(check({ ...CONFORMING, [file]: '' })), [kind], file);
  }
});

test('domain/prompts/ holds prose and the module generated from it, and no code of its own', () => {
  const prompts = {
    ...CONFORMING,
    'widget/domain/prompts/rules.md': 'Never guess.',
    'widget/domain/prompts/prompts.gen.ts': 'export const PROMPT_TEXT = {};',
  };
  assert.deepEqual(check(prompts).outstanding, []);
  assert.deepEqual(
    kinds(check({ ...prompts, 'widget/domain/prompts/rules.policy.ts': 'export const R = 1;' })),
    ['file-name-not-admitted'],
  );
});

test('domain/prompts/ nests one level of folders, of prose alone', () => {
  const prompts = {
    ...CONFORMING,
    'widget/domain/prompts/system/rules.md': 'Never guess.',
    'widget/domain/prompts/wake/failed-session.md': 'Read the session.',
    'widget/domain/prompts/prompts.gen.ts': 'export const PROMPT_TEXT = {};',
  };
  assert.deepEqual(check(prompts).outstanding, []);
  assert.deepEqual(
    kinds(
      check({ ...prompts, 'widget/domain/prompts/system/rules.policy.ts': 'export const R = 1;' }),
    ),
    ['file-name-not-admitted'],
  );
  assert.deepEqual(
    kinds(check({ ...prompts, 'widget/domain/prompts/system/hosts/cases.md': 'Ask which.' })),
    ['layer-too-deep'],
  );
  assert.deepEqual(
    kinds(
      check({
        ...CONFORMING,
        'widget/domain/value-objects/money/amount.value-object.ts': 'export class A {}',
      }),
    ),
    ['layer-too-deep'],
  );
});

test('the caps bite, and only on the file kind they name', () => {
  const long = (lines) => `${'// x\n'.repeat(lines - 1)}export class C {}`;
  for (const [path, cap, kind] of [
    ['commands/create-widget/create-widget.http.controller.ts', 110, 'controller-over-cap'],
    ['commands/create-widget/create-widget.command-handler.ts', 120, 'handler-over-cap'],
    ['queries/find-widgets/find-widgets.query-handler.ts', 120, 'handler-over-cap'],
  ]) {
    const having = (lines) => kinds(check({ ...CONFORMING, [`widget/${path}`]: long(lines) }));
    assert.deepEqual(having(cap), [], path);
    assert.deepEqual(having(cap + 1), [kind], path);
  }
});

test('a ledger entry silences exactly its own (path, kind), and nothing else', () => {
  const broken = { ...CONFORMING, 'widget/widget.service.ts': '' };
  const ledger = [
    { path: 'src/widget/widget.service.ts', kind: 'service-at-module-root', reason: 'owed' },
  ];
  assert.deepEqual(check(broken, { ledger }).outstanding, []);

  // A finding the entry does not name, at another path, is still reported.
  assert.deepEqual(
    kinds(check({ ...broken, 'widget/widget.controller.ts': 'class C {}' }, { ledger })),
    ['controller-at-module-root'],
  );
});

test('a ledger entry that no longer matches is itself an error', () => {
  const ledger = [
    { path: 'src/widget/gone.service.ts', kind: 'service-at-module-root', reason: 'owed' },
  ];
  assert.deepEqual(kinds(check(CONFORMING, { ledger })), ['paid-debt']);
});

test('a ledger entry says why it is owed, or it is itself an error', () => {
  const broken = { ...CONFORMING, 'widget/widget.service.ts': '' };
  for (const reason of [undefined, '', '   ']) {
    const ledger = [
      { path: 'src/widget/widget.service.ts', kind: 'service-at-module-root', reason },
    ];
    assert.deepEqual(kinds(check(broken, { ledger })), ['ledger-entry-without-reason'], reason);
  }
});

test('a file that reads the raw clock is named with its reason, and a named one still reads it', () => {
  const file = 'widget/domain/widget.policy.ts';
  const reading = (line) => ({ ...CONFORMING, [file]: `${line}\n` });
  const clockReads = { [file]: 'compares an expiry' };

  assert.deepEqual(kinds(check(reading('const now = Date.now();'))), ['clock-read-unlisted']);
  assert.deepEqual(kinds(check(reading('const now = new Date().getTime();'))), [
    'clock-read-unlisted',
  ]);
  assert.deepEqual(kinds(check(reading('const now = Date.now();'), { clockReads })), []);
  assert.deepEqual(kinds(check(reading('const now = Time.now();'), { clockReads })), [
    'stale-clock-read',
  ]);
  for (const line of [
    'const now = Time.now();',
    '// Never Date.now() + 1.',
    '/** * Date.now() */',
  ]) {
    assert.deepEqual(kinds(check(reading(line))), [], line);
  }
});

test('nobody adds to the raw clock, a named file included', () => {
  const file = 'widget/domain/widget.policy.ts';
  const clockReads = { [file]: 'compares an expiry' };
  const checked = (line, options) => kinds(check({ ...CONFORMING, [file]: line }, options));

  for (const line of [
    'const until = Date.now() + 60_000;',
    'const age = Date.now() - startedAt;',
    'const left = expiresAt - Date.now();',
    'const minutes = Date.now() / 60_000;',
    'const age = new Date().getTime()\n  - startedAt;',
  ]) {
    assert.deepEqual(checked(line, { clockReads }), ['clock-arithmetic'], line);
    assert.deepEqual(checked(line), ['clock-arithmetic'], line);
  }
  for (const line of ['Math.floor(Date.now() / 1000)', 'at.getTime() <= Date.now()']) {
    assert.deepEqual(checked(line, { clockReads }), [], line);
  }
});

test('a mapper maps: under its cap, and building no domain event', () => {
  const long = (n) => `${'// x\n'.repeat(n)}export class WidgetMapper {}`;
  assert.deepEqual(kinds(check({ ...CONFORMING, 'widget/database/widget.mapper.ts': long(300) })), [
    'mapper-over-cap',
  ]);
  // At the cap is within it.
  assert.deepEqual(
    check({ ...CONFORMING, 'widget/database/widget.mapper.ts': long(299) }).outstanding,
    [],
  );

  // The event classes are the domain's to raise; a mapper may still read an
  // entity, a policy's types or a DTO.
  const raising = [
    "import { WidgetCreated } from '../domain/events/widget-created.domain-event';",
    "import {\n  WidgetCreated,\n} from '../domain/events/widget-created.domain-event';",
    'import type { WidgetCreated } from "./domain/events/widget-created.domain-event";',
  ];
  for (const line of raising) {
    const mapper = `${line}\nexport class WidgetMapper {}`;
    assert.deepEqual(
      kinds(check({ ...CONFORMING, 'widget/database/widget.mapper.ts': mapper })),
      ['mapper-imports-domain-event'],
      line,
    );
  }
  const mapping = [
    "import { WidgetEntity } from '../domain/widget.entity';",
    "import type { DomainEvent } from '@oppenheimer/backend-ddd';",
    '// a domain-event is mentioned here, not imported',
  ].join('\n');
  assert.deepEqual(
    check({ ...CONFORMING, 'widget/database/widget.mapper.ts': `${mapping}\nexport class M {}` })
      .outstanding,
    [],
  );

  // The rule is the mapper's: a handler that names an event is not a mapper.
  assert.deepEqual(
    check({
      ...CONFORMING,
      'widget/commands/create-widget/create-widget.command-handler.ts':
        "import { WidgetCreated } from '../../domain/events/widget-created.domain-event';",
    }).outstanding,
    [],
  );
});

test('a mapper is in the layer it serves, and not at the root of a module', () => {
  const atRoot = { ...CONFORMING, 'widget/widget.mapper.ts': 'export class WidgetMapper {}' };
  assert.deepEqual(kinds(check(atRoot)), ['mapper-at-module-root']);

  const vendors = 'widget/infrastructure/widget-forecast.mapper.ts';
  assert.deepEqual(check({ ...CONFORMING, [vendors]: '' }).outstanding, []);
  // In dtos/ the name says that it builds the answer, and no other layer holds one.
  for (const path of ['widget/dtos/widget.mapper.ts', 'widget/application/widget.mapper.ts']) {
    assert.deepEqual(kinds(check({ ...CONFORMING, [path]: '' })), ['file-name-not-admitted'], path);
  }
  for (const layer of ['database', 'infrastructure']) {
    const path = `widget/${layer}/widget-card-response.mapper.ts`;
    assert.deepEqual(kinds(check({ ...CONFORMING, [path]: '' })), ['file-name-not-admitted'], path);
  }
});

test('a response DTO built outside a mapper is reported; the mapper and the DTO file may build one', () => {
  // A response envelope built in the controller, past the mapper.
  const controller = 'widget/queries/find-widgets/find-widgets.http.controller.ts';
  for (const body of [
    '  @Get()\nexport class C { f() { const dto = new WidgetResponseDto(); return dto; } }',
    '  @Get()\nexport class C { f(w) { return w as WidgetResponseDto; } }',
    '  @Get()\nexport class C { f(w) { return { id: w.id } satisfies WidgetResponseDto; } }',
  ]) {
    assert.deepEqual(kinds(check({ ...CONFORMING, [controller]: body })), [
      'response-dto-outside-mapper',
    ]);
  }
  // A repository shaping a row into a response is the same breach.
  assert.deepEqual(
    kinds(
      check({
        ...CONFORMING,
        'widget/database/widget.repository.ts':
          'export class WidgetRepository { f(r) { return new WidgetResponseDto(r); } }',
      }),
    ),
    ['response-dto-outside-mapper'],
  );
  // The mapper is where it belongs; a type-only mention is not a build.
  assert.deepEqual(
    check({
      ...CONFORMING,
      'widget/dtos/widget-response.mapper.ts':
        'export class WidgetResponseMapper { toResponse(w): WidgetResponseDto { const d = new WidgetResponseDto(); return d; } }',
      [controller]:
        '  @Get()\nexport class C { f(): Promise<WidgetResponseDto[]> { return this.q; } }',
    }).outstanding,
    [],
  );
});

test('the CLI checks apps/api against its ledger, and it is current', () => {
  // `fileURLToPath`, not `.pathname`: a URL's path is percent-encoded, so a
  // checkout under a directory with a space in it ("Macintosh SSD") spawns
  // node on a path that does not exist and the run fails for a reason that
  // has nothing to do with the contract under test.
  const script = fileURLToPath(new URL('./structure.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8' });

  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /API structure: \d+ modules conform/);
});

/**
 * `production-imports-no-tests` in apps/api/.dependency-cruiser.cjs, run over
 * trees built for it. Import direction is dependency-cruiser's, so the rule
 * lives there; these fixtures are what prove it bites, through the same
 * resolver and options `pnpm --filter @oppenheimer/api arch` uses.
 */
const apiRequire = createRequire(new URL('../../../apps/api/package.json', import.meta.url));
const ARCH = apiRequire('./.dependency-cruiser.cjs');
const NO_TESTS = ARCH.forbidden.find((rule) => rule.name === 'production-imports-no-tests');

async function cruiseTests(files) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-arch-'));
  roots.push(root);
  const all = {
    'tsconfig.json': JSON.stringify({
      compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } },
    }),
    'src/widget/__tests__/widget.spec-support.ts': 'export const fake = 1;\nexport type Fake = 1;',
    'src/widget/domain/__tests__/widget.policy.spec.ts': 'export const suite = 1;',
    'src/gadget/__tests__/gadget.spec-support.ts': 'export const fake = 1;',
    'src/widget/modules/part/__tests__/part.spec-support.ts': 'export const fake = 1;',
    'src/__tests__/integration-services.ts': 'export const servers = 1;',
    'src/widget/domain/inspect.policy.ts': 'export const rule = 1;',
    'src/widget/domain/widget.specs.types.ts': 'export type Specs = 1;',
    'src/widget/domain/widget.spec-supporter.ts': 'export const s = 1;',
    'src/widget/__tests__x/widget.factory.ts': 'export const t = 1;',
    ...files,
  };
  for (const [path, contents] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const { output } = await cruise(
      ['src'],
      { ...ARCH.options, ruleSet: { forbidden: [NO_TESTS] }, validate: true },
      undefined,
      { tsConfig: extractTSConfig(join(root, 'tsconfig.json')) },
    );
    return output.summary.violations.map(({ from, to }) => `${from} -> ${to}`);
  } finally {
    process.chdir(cwd);
  }
}

const POLICY = 'src/widget/domain/widget.policy.ts';
const fromPolicy = (line) => cruiseTests({ [POLICY]: `${line}\nexport const rule = 1;\n` });

test('production code that imports or re-exports test code breaks production-imports-no-tests', async () => {
  assert.ok(NO_TESTS, 'apps/api/.dependency-cruiser.cjs declares production-imports-no-tests');
  for (const [line, target] of [
    [
      "import { fake } from '../__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "import type { Fake } from '../__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "import { type Fake } from '../__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    ["import '../__tests__/widget.spec-support';", 'src/widget/__tests__/widget.spec-support.ts'],
    [
      "export * from '../__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "export { fake } from '../__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "export type { Fake } from '../__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "import fakes = require('../__tests__/widget.spec-support');",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "export const load = () => import('../__tests__/widget.spec-support');",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "import { suite } from './__tests__/widget.policy.spec';",
      'src/widget/domain/__tests__/widget.policy.spec.ts',
    ],
    // Another module's helpers, and the app-wide ones, are no nearer production.
    [
      "import { fake } from '../../gadget/__tests__/gadget.spec-support';",
      'src/gadget/__tests__/gadget.spec-support.ts',
    ],
    [
      "import { fake } from '../modules/part/__tests__/part.spec-support';",
      'src/widget/modules/part/__tests__/part.spec-support.ts',
    ],
    [
      "import { servers } from '../../__tests__/integration-services';",
      'src/__tests__/integration-services.ts',
    ],
    // The tsconfig's `@/*` alias and its `baseUrl` reach the same files.
    [
      "import { fake } from '@/widget/__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
    [
      "import { fake } from 'src/widget/__tests__/widget.spec-support';",
      'src/widget/__tests__/widget.spec-support.ts',
    ],
  ]) {
    assert.deepEqual(await fromPolicy(line), [`${POLICY} -> ${target}`], line);
  }
});

test('a production file is held to production-imports-no-tests wherever it is', async () => {
  for (const path of [
    'src/main.ts',
    'src/config/app.config.ts',
    'src/database/seed.ts',
    'src/widget/modules/part/domain/part.policy.ts',
  ]) {
    const up = relative(dirname(path), 'src') || '.';
    assert.deepEqual(
      await cruiseTests({
        [path]: `import { servers } from '${up}/__tests__/integration-services';`,
      }),
      [`${path} -> src/__tests__/integration-services.ts`],
      path,
    );
  }
});

test('tests may import tests, and a mention or a lookalike is not an import of one', async () => {
  assert.deepEqual(
    await cruiseTests({
      'src/widget/domain/__tests__/widget.entity.spec.ts':
        "import { fake } from '../../__tests__/widget.spec-support';",
      'src/widget/commands/create-widget/__tests__/create-widget.command-handler.spec.ts':
        "import type { Fake } from '../../../__tests__/widget.spec-support';\nexport * from '../../../__tests__/widget.spec-support';",
      'src/widget/__tests__/widget-sockets.spec-support.ts':
        "export { fake } from './widget.spec-support';",
      'src/__tests__/schema.integration.spec.ts':
        "import { servers } from './integration-services';\nimport { fake } from '../widget/__tests__/widget.spec-support';",
    }),
    [],
  );
  for (const line of [
    "// import { fake } from '../__tests__/widget.spec-support';",
    "/**\n * The fixtures in `__tests__/widget.spec-support.ts` are that day's feed.\n */",
    "const where = '../__tests__/widget.spec-support';",
    "import { rule } from './inspect.policy';",
    "import type { Specs } from './widget.specs.types';",
    "import { s } from './widget.spec-supporter';",
    "import { t } from '../__tests__x/widget.factory';",
  ]) {
    assert.deepEqual(await fromPolicy(line), [], line);
  }
});
