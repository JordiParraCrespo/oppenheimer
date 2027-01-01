/**
 * What went by once, when somebody tried to break the rules without being asked about it. A question
 * on a decision has no pattern, and is asked of each file that changes in its `paths`. Most of the
 * others name the lines that a file gains or loses. Whoever takes one of these kinds of file or of
 * line out of a question sees here what goes by again. That each question is about files and lines
 * that are there is in `questions.test.mjs`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isIn, questionsIn, raisedBy } from '../../.agents/hooks/verification.mjs';

const QUESTIONS = questionsIn(fileURLToPath(new URL('../..', import.meta.url)));

const HOSTS = 'apps/api/src/hosts';
const HANDLER = `${HOSTS}/commands/rename-host/rename-host.command-handler.ts`;
const REQUEST = `${HOSTS}/commands/rename-host/rename-host.request.dto.ts`;
const RESPONSE = `${HOSTS}/dtos/host.response.dto.ts`;
const REPOSITORY = `${HOSTS}/database/host.repository.ts`;
const ENTITY_OF_TABLE = `${HOSTS}/database/host.orm-entity.ts`;
const GUARD = `${HOSTS}/guards/host.guard.ts`;
const MIGRATION = 'apps/api/src/database/migrations/1790000000000-host.ts';
const SHARED = 'packages/shared/src/schemas/host.schema.ts';
const RUNNER = 'apps/runner/internal';

const CONSOLE = 'apps/web/src/hosts';
const UNIT = `${CONSOLE}/screens/hosts-settings`;
/** One file in each place where a module of the console draws: its units, what is private to one, what they share. */
const DRAWN = [
  `${CONSOLE}/screens/add-host.tsx`,
  `${UNIT}/hosts-settings.tsx`,
  `${UNIT}/host-row.tsx`,
  `${UNIT}/host-problems/host-problems.tsx`,
  `${CONSOLE}/tables/hosts-table/hosts-table.tsx`,
  `${CONSOLE}/tables/host-cell.tsx`,
  `${CONSOLE}/dialogs/rename-host.tsx`,
  `${CONSOLE}/dialogs/rename-host/rename-host-form.tsx`,
  `${CONSOLE}/host-pane/host-pane.tsx`,
  `${CONSOLE}/components/host-name.tsx`,
  `${CONSOLE}/forms/host-form.tsx`,
];
/** The same for its hooks, and for its plain functions: those of a unit, of one inside it, of the module. */
const HOOKS = [UNIT, `${UNIT}/host-problems`, CONSOLE].map((at) => `${at}/hooks/use-host-name.ts`);
const FUNCTIONS = [UNIT, `${UNIT}/host-problems`, CONSOLE].map((at) => `${at}/lib/host-order.ts`);

/** A path or a line for each of these words. */
const forEachOf = (words, said) => words.split(' ').map(said);

/** The kinds of file, beside a handler and a repository, in which a write or a list can be. */
const APPLICATION = forEachOf(
  'domain-event-handler resolver policy factory',
  (kind) => `${HOSTS}/application/host-usage.${kind}.ts`,
);
const REACHES_OUT = forEachOf(
  'adapter gateway',
  (kind) => `${HOSTS}/infrastructure/host-facts.${kind}.ts`,
);
const PROCESSOR = `${HOSTS}/infrastructure/host-usage.processor.ts`;
/** Its rows', the responses', and that of what an adapter hears from outside. */
const MAPPERS = forEachOf(
  'database/host dtos/host-response infrastructure/host-facts',
  (which) => `${HOSTS}/${which}.mapper.ts`,
);

const PRODUCT_NOTES = forEachOf('decisions roadmap', (note) => `product/${note}.md`);

/** The questions on a decision, each with the kinds of file that it has to be asked about. */
const ASKED_OF_ANY_CHANGE = {
  'rule-is-in-the-domain-once': [
    HANDLER,
    REQUEST,
    RESPONSE,
    REPOSITORY,
    ENTITY_OF_TABLE,
    GUARD,
    `${HOSTS}/commands/rename-host/rename-host.command.ts`,
    `${HOSTS}/commands/rename-host/rename-host.http.controller.ts`,
    `${HOSTS}/queries/find-host/find-host.query.ts`,
    `${HOSTS}/queries/find-host/find-host.query-handler.ts`,
    `${HOSTS}/application/host-usage.port.ts`,
    `${HOSTS}/application/host-kind.registry.ts`,
    `${HOSTS}/application/host-reach.policy.ts`,
    `${HOSTS}/infrastructure/host-facts.gateway.ts`,
    ...MAPPERS,
    'apps/api/src/config/mail.config.ts',
    ...forEachOf(
      'domain-event-handler processor resolver factory adapter util interceptor decorator',
      (kind) => `${HOSTS}/application/host-usage.${kind}.ts`,
    ),
  ],
  'file-does-what-its-suffix-says': [
    HANDLER,
    `${HOSTS}/commands/rename-host/rename-host.http.controller.ts`,
    `${HOSTS}/queries/find-host/find-host.query-handler.ts`,
    ...MAPPERS,
    ...forEachOf(
      'domain-event-handler processor policy resolver factory registry adapter gateway util data repository guard interceptor',
      (kind) => `${HOSTS}/application/host-usage.${kind}.ts`,
    ),
  ],
  'port-holds-one-job': [`${HOSTS}/application/host-usage.port.ts`],
  'reads-of-the-same-rows-agree': [REPOSITORY],
  'index-and-query-fit': [REPOSITORY, ENTITY_OF_TABLE, MIGRATION],
  'row-refuses-what-the-product-refuses': [
    `${HOSTS}/domain/host.entity.ts`,
    `${HOSTS}/domain/value-objects/host-name.value-object.ts`,
    ENTITY_OF_TABLE,
    MIGRATION,
  ],
  'last-release-can-still-write': [MIGRATION],
  'description-is-true': [
    RESPONSE,
    `${HOSTS}/commands/rename-host/rename-host.http.controller.ts`,
    `${HOSTS}/decorators/host-read.decorator.ts`,
    'apps/mcp/src/tools/hosts.ts',
  ],
  'membership-and-role-are-one-write': forEachOf(
    'organizations roles auth users admin profile',
    (module) => `apps/api/src/${module}/database/member.repository.ts`,
  ),
  'turn-is-decided-in-the-engine': [
    'packages/agents-sdk/src/loop/run-turn.ts',
    'packages/backend/agents/src/claude/claude-engine.ts',
    'apps/api/src/bots-chat/application/turns/bot-turn.ts',
    'apps/api/src/bots-chat/domain/turns/bot-turn.policy.ts',
  ],
  'guest-gets-only-their-own': [
    ...forEachOf(
      'turns channels messages memory tools',
      (folder) => `apps/api/src/bots-chat/application/${folder}/channel-reply.ts`,
    ),
    ...forEachOf(
      'slack telegram whatsapp artifacts',
      (module) => `apps/api/src/${module}/database/account.repository.ts`,
    ),
  ],
  'every-client-gets-the-same-answer': [
    'packages/frontend/consumer/src/modules/hosts/host-order.ts',
    SHARED,
    'packages/shared/src/routes.ts',
    'apps/cli/src/lib/session-words.ts',
    'apps/mcp/src/session-tools.ts',
  ],
  'each-piece-is-in-its-layer': [
    ...DRAWN,
    ...HOOKS,
    ...FUNCTIONS,
    'apps/web/src/routes/_authenticated/hosts.tsx',
    ...forEachOf('lib providers', (folder) => `apps/web/src/${folder}/hosts/open-host.ts`),
    ...forEachOf('app features lib', (folder) => `apps/mobile/${folder}/hosts/host-list.tsx`),
    ...forEachOf(
      'core consumer web mobile design-system/web design-system/mobile',
      (kit) => `packages/frontend/${kit}/src/modules/hosts/host-order.ts`,
    ),
  ],
  'screen-is-true-in-every-state': [
    ...DRAWN,
    ...HOOKS,
    ...FUNCTIONS,
    ...forEachOf('lib providers routes', (folder) => `apps/web/src/${folder}/hosts/host-list.tsx`),
    ...forEachOf('app features', (folder) => `apps/mobile/${folder}/hosts/host-list.tsx`),
    ...forEachOf('core consumer', (kit) => `packages/frontend/${kit}/src/modules/hosts/order.ts`),
    ...forEachOf('core consumer', (kit) => `packages/frontend/${kit}/src/react/hosts/use-host.ts`),
    ...forEachOf('web mobile', (kit) => `packages/frontend/${kit}/src/layout/page-header.tsx`),
    ...forEachOf(
      'web mobile',
      (kit) => `packages/frontend/design-system/${kit}/src/components/badge.tsx`,
    ),
    'apps/extension/src/popup/app.tsx',
  ],
  'change-reaches-every-open-screen': ['packages/frontend/consumer/src/react/hosts/use-host.ts'],
  'address-and-guard-still-hold': [
    'apps/web/src/routes/_authenticated/hosts.tsx',
    'apps/web/src/auth/screens/login/login.tsx',
    'apps/web/src/lib/nav.ts',
    `${CONSOLE}/lib/hosts-search.ts`,
    `${CONSOLE}/tables/hosts-table/lib/hosts-search.ts`,
    'packages/frontend/web/src/auth/components/auth-form-failure.tsx',
    'packages/frontend/web/src/auth/lib/redirect-signed-in.ts',
  ],
  'runner-rule-is-in-its-domain': [
    `${RUNNER}/sessions/app/service.go`,
    `${RUNNER}/sessions/adapters/tmux/tmux.go`,
    `${RUNNER}/cli/sessions.go`,
    `${RUNNER}/command/sessions_close.go`,
    `${RUNNER}/daemon/link_routes.go`,
    `${RUNNER}/doctor/problems.go`,
    `${RUNNER}/layout/paths.go`,
    `${RUNNER}/localapi/localapi.go`,
    `${RUNNER}/link/link.go`,
    `${RUNNER}/direct/direct.go`,
  ],
  'link-message-is-handled-in-its-context': [
    `${RUNNER}/cli/sessions.go`,
    `${RUNNER}/command/sessions_close.go`,
    `${RUNNER}/daemon/link_routes.go`,
    'apps/runner/cmd/runner/main.go',
  ],
  'account-sees-only-its-own': forEachOf(
    'cli command daemon doctor layout localapi link pairing sessions telegram whatsapp host',
    (folder) => `${RUNNER}/${folder}/accounts.go`,
  ),
  'older-runner-is-sent-only-what-it-knows': [
    'packages/shared/src/protocol/messages.ts',
    'apps/api/src/relay/infrastructure/relay.gateway.ts',
    `${RUNNER}/link/link.go`,
  ],
  'shared-go-knows-no-product': ['packages/go/ws/hub.go'],
  'missing-setting-takes-one-feature-away': [
    'apps/api/src/config/mail-limits.ts',
    'apps/api/src/main.ts',
    'docker/docker-compose.prod.yml',
  ],
  'nothing-still-says-the-old-thing': PRODUCT_NOTES,
  'decision-is-in-its-note': PRODUCT_NOTES,
};

/** Each other question with the files and lines that have to raise it. */
const RAISES = {
  'helper-was-searched-for': [[`${HOSTS}/domain/host.entity.ts`, ['  get isStale(): boolean {']]],
  'value-lives-with-its-owner': [
    ['apps/api/src/config/mail.config.ts', ['  maxPerHour: z.coerce.number().default(60),']],
  ],
  'outside-data-is-parsed-once': [
    [
      `${HOSTS}/commands/rename-host/rename-host.http.controller.ts`,
      [
        '    @Request() request: IncomingMessage,',
        ...forEachOf(
          'query params body rawBody headers cookies',
          (part) => `    const { name } = request.${part};`,
        ),
      ],
    ],
    [GUARD, ['    const caller = context.switchToHttp().getRequest();']],
    [SHARED, ['  facts: z.any(),']],
    [HANDLER, ['    facts: unknown,', '    facts: Record<string, unknown>,']],
    [
      `${HOSTS}/infrastructure/host-facts.gateway.ts`,
      [
        '  facts: z.custom<Facts>(),',
        'const answerSchema = z.looseObject({ id: z.string() });',
        '  .passthrough();',
        '  .loose();',
      ],
    ],
  ],
  'two-edits-both-hold': [
    ...[GUARD, PROCESSOR, ...APPLICATION, ...REACHES_OUT].map((path) => [
      path,
      ['    await this.hosts.touch(host);'],
    ]),
    [
      HANDLER,
      forEachOf(
        'pause resume finish expire retire spend revoke cancel settle archive',
        (change) => `    const isDone = this.hosts.${change}(host, manager);`,
      ),
    ],
    [
      REPOSITORY,
      [
        "    return manager.delete('host', { id });",
        '         OR "claimedUntil" < now()',
        '         OR NOT "isClaimed"',
        '         OR ("claimedUntil" IS NULL)',
      ],
    ],
  ],
  'row-past-the-last-is-reached': [
    [SHARED, ['  meta: pageMetaSchema,']],
    [REQUEST, ['  limit: number;']],
    [RESPONSE, ["    additionalProperties: { type: 'string' },"]],
    [REPOSITORY, ['    if (page.nextCursor === null) return rows;', '    return { rows, meta };']],
    ...[
      `${HOSTS}/queries/find-hosts/find-hosts.query-handler.ts`,
      `${HOSTS}/queries/find-hosts/find-hosts.http.controller.ts`,
      `${HOSTS}/application/host-usage.resolver.ts`,
      ...MAPPERS,
      ...REACHES_OUT,
    ].map((path) => [path, ['    return { rows, meta };']]),
    [
      'packages/frontend/consumer/src/react/hosts/use-host.ts',
      [
        '  const host = hosts.find(({ id }) => id === hostId);',
        '  const host = hosts.find((each) => each.id === hostId);',
      ],
    ],
  ],
  'text-is-safe-where-it-lands': [
    [
      'apps/api/src/mail/infrastructure/mail-body.adapter.ts',
      [`    return \`<b>\${host.name}\`;`, `    return \`\${host.name}</b>\`;`],
    ],
  ],
  'matched-by-id': [
    [
      HANDLER,
      [
        '    if (NOT_OURS.includes(error.name)) return null;',
        '    switch (error?.name) {',
        '    switch ((error as Error).name) {',
        '    if ((error as HostError).status === 409) return null;',
        '    switch (error.status) {',
        '    if ([404, 409].includes(error.status)) return null;',
        '    if (error.getStatus() === 409) return null;',
        '    switch (error.getStatus()) {',
        '    if (error.statusCode === 409) return null;',
        '    const { name } = error;',
        '    const { code, status } = error;',
        '    const { code, statusCode } = error;',
      ],
    ],
    ...[`${CONSOLE}/dialogs/rename-host.tsx`, ...HOOKS].map((path) => [
      path,
      ['      if (error.status === 409) setTaken(true);'],
    ]),
  ],
  'two-creates-make-one': [
    [
      HANDLER,
      [
        '    const taken = await this.hosts.findByName(scope, wanted);',
        ...forEachOf(
          'Name Slug Email Title Handle',
          (what) => `    const taken = await this.hosts.findOneBy${what}(scope, wanted);`,
        ),
        '    const taken = await this.hosts.findNamed(scope, wanted);',
        ...forEachOf(
          'isNameTaken nameTaken isNameInUse hasName hasSameName nameExists findExisting findDuplicate',
          (asks) => `    if (await this.hosts.${asks}(scope, wanted)) return Err(taken());`,
        ),
      ],
    ],
    // The insert that a new limit is for may be there already.
    [
      REPOSITORY,
      [
        '    const held = await manager.count(HostOrmEntity, { where });',
        '      .getExists();',
        '      .getCount();',
        ...forEachOf(
          'HOSTS_MAX HOSTS_LIMIT HOSTS_CAP HOSTS_PER_ACCOUNT MAX_HOSTS LIMIT_HOSTS max limits.maxHosts limit cap fence.cap hostsLimit',
          (cap) => `    return held.length >= ${cap};`,
        ),
        ...forEachOf('maxHosts limit', (cap) => `    if (${cap} <= held) return false;`),
        ...forEachOf('max cap', (cap) => `    if (${cap} - held <= 0) return false;`),
      ],
    ],
  ],
  'secret-stays-inside': [
    // Under a name that says nothing of a secret, a new column is all there is to see.
    [
      MIGRATION,
      [
        '        "code" character varying(64) NOT NULL,',
        '        code character varying(64) NOT NULL,',
        ...forEachOf(
          'character(6) char(6) varchar(64) text citext json jsonb bytea',
          (type) => `        "code" ${type} NOT NULL,`,
        ),
        ...forEachOf(
          'character(6) char(6) varchar(64) text citext json jsonb bytea',
          (type) => `        code ${type}`,
        ),
        "        code text DEFAULT 'none',",
        "        code text CHECK (code <> ''),",
        '        code varchar(64),',
        '      ALTER TABLE host ADD code varchar(24)',
        '      ALTER TABLE host ADD COLUMN code text',
        '      ALTER TABLE host ADD COLUMN IF NOT EXISTS code text',
        '      ALTER TABLE host ADD COLUMN code citext',
        // Most migrations line their columns up.
        '        "code"           varchar(64) NOT NULL,',
        '        code             varchar(64) NOT NULL,',
        '        code text         NOT NULL,',
        '        "code"           TEXT NOT NULL,',
        '        "code" TEXT           NOT NULL,',
        '      ALTER TABLE host ADD COLUMN code   text',
        ...forEachOf('text[] varchar(8)[]', (type) => `        codes ${type} NOT NULL,`),
        ...forEachOf('text TEXT', (type) => `        code ${type},`),
        ...forEachOf(
          'CHAR(6) CHARACTER(6) VARCHAR(64) TEXT TEXT[] CITEXT JSON JSONB BYTEA',
          (type) => `        "code" ${type} NOT NULL,`,
        ),
        // At the end of the statement, where neither a comma nor the line's end follows the type.
        ...forEachOf(
          'TEXT CITEXT JSON JSONB BYTEA',
          (type) => `      \`ALTER TABLE "host" ADD COLUMN "code" ${type}\`,`,
        ),
        '      ALTER TABLE host ADD code TEXT;',
        '        code CHARACTER VARYING(64),',
        '      ALTER TABLE host ADD COLUMN code TEXT',
        // The last column of a new table has nothing after its type.
        '        "code" TEXT',
      ],
    ],
    [
      HANDLER,
      [
        "    const link = randomBytes(32).toString('base64url');",
        '    const pin = randomInt(PIN_MAX);',
        '    const link = crypto.getRandomValues(new Uint8Array(32));',
        '    this.logger.log({ feedToken });',
      ],
    ],
    [
      ENTITY_OF_TABLE,
      ['  token!: string;', '  readonly feedToken: string;', '  feedToken?: string;'],
    ],
    [
      `${HOSTS}/dtos/host-response.mapper.ts`,
      ['    response.token = webhook.token;', '    response.feedToken = props.feedToken;'],
    ],
    ['apps/cli/src/lib/credentials.ts', ['  await writeFile(path, JSON.stringify({ token }));']],
    ...forEachOf('schemas/host.schema protocol/pairing workspace-events/host', (file) => [
      `packages/shared/src/${file}.ts`,
      ['  token: z.string(),', '  feedToken: z.string(),', '  feed_token: z.string(),'],
    ]),
  ],
  'one-instant-and-the-readers-day': [
    [
      'apps/web/src/automations/lib/time.ts',
      ["  return dateFormatter(locale, { month: 'short', timeZone }).format(at);"],
    ],
    [
      'apps/web/src/automations/run-history-card/run-history-card.tsx',
      ['  const zone = viewerTimeZone();'],
    ],
    [HANDLER, ['    const now = this.clock.now().toDate();']],
  ],
  'linter-asks-as-much-as-before': [
    ['scripts/practices/questions/api.json', ['      "apps/api/src/**/*.repository.ts"']],
    [
      'scripts/practices/database/count-then-insert.mjs',
      ['  /^(archive|cancel|create)(?![a-z])/;'],
    ],
    ['scripts/practices/support/paths.mjs', ["  !path.includes('/hosts/') &&"]],
    [`${RUNNER}/arch/arch_test.go`, ['var allowedUnderNet = []string{"net/http", "os/exec"}']],
    [
      'scripts/checks/frontend/structure/react-effects.mjs',
      ['const COVERED = /^apps\\/web\\/src\\//;'],
    ],
    [
      'scripts/checks/frontend/structure/module-layout.mjs',
      ["      if (name === 'hosts') continue;"],
    ],
  ],
  'command-to-a-host-can-come-twice': [
    [
      'apps/api/src/sessions/infrastructure/relay-dispatch.adapter.ts',
      ['        commandId: randomUUID(),'],
    ],
    [`${RUNNER}/daemon/link_commands.go`, ['\t\tif subject.CommandID == "" {']],
    [`${RUNNER}/link/replays.go`, ['func (r *Replays[T]) Get(commandID string) (T, bool) {']],
    [`${RUNNER}/direct/handshake.go`, ['\tcase m.T == msgHello && !h.proved:']],
  ],
  'terminal-bytes-stay-whole': [
    [`${RUNNER}/sessions/adapters/terminal/attach.go`, ['\t\t\t\tatt.flow.Credit(n)']],
    [`${RUNNER}/link/outbox.go`, ['const attachmentQueue = 64']],
    [`${RUNNER}/direct/direct.go`, ['\tfor dc.BufferedAmount() > bufferHigh {']],
  ],
  'host-stays-the-record': [
    [
      'apps/api/src/sessions/infrastructure/relay-session-changes.adapter.ts',
      [
        '  private readonly answered = new Map<string, SessionChanges>();',
        '  private readonly answered: Map<string, SessionChanges> = new Map();',
        '  private readonly answered = new BoundedMap<string, SessionChanges>(MAX_ANSWERS);',
      ],
    ],
  ],
  'next-vendor-is-one-class': [
    [
      HANDLER,
      forEachOf(
        'provider provider.id provider?.id provider.name providerId vendor (await_this.provider())',
        (named) => `    if (${named.replace('_', ' ')} === 'groq') return null;`,
      ),
    ],
    [
      HANDLER,
      [
        "    if (provider !== 'groq') return null;",
        "    if ('groq' === provider.id) return null;",
        "    if ('groq' !== this.vendor) return null;",
        ...forEachOf('chatgpt deepseek gemini glm xai', (vendor) => `      case '${vendor}':`),
      ],
    ],
  ],
  'sql-answer-is-read-by-key': [
    [
      REPOSITORY,
      [
        ...forEachOf('rows [...rows] batch chunk toInsert', (many) => `      .values(${many})`),
        ...forEachOf(
          'rows [...rows] rows.map((row)=>row) batch chunk toInsert',
          (many) => `    await manager.insert(HostOrmEntity, ${many});`,
        ),
        ...forEachOf(
          'rowBatch rowChunk toInsert',
          (many) => `    await manager.getRepository(HostOrmEntity).insert(${many});`,
        ),
        '      .values(found.map((host) => this.mapper.toPersistence(host)))',
        '      .orIgnore()',
        "      .orUpdate(['label'], ['id'])",
        "      .returning(['id'])",
      ],
    ],
  ],
  'shared-is-read-on-both-sides': [
    ['packages/shared/src/routes.ts', ["export const HOSTS_ROUTE = '/hosts';"]],
    [
      REQUEST,
      [
        "import { z } from 'zod';",
        'export const renameHostSchema = z.object({ name });',
        'export class RenameHostRules {',
      ],
    ],
  ],
  'excuse-is-true': [
    ['apps/api/src/app.module.ts', ["    consumer.apply(rawBody).forRoutes('/hooks');"]],
    [RESPONSE, ['  @ApiHideProperty()', '  @ApiExcludeEndpoint()']],
    [`${UNIT}/host-row.tsx`, ["  'use no forget';", "  'use no memo';"]],
  ],
  'exception-in-a-check-is-true': [
    [
      'apps/api/src/__tests__/named-errors.spec.ts',
      ["  'pull-requests/application/app-address.policy.ts app.error',"],
    ],
    [
      'apps/api/src/__tests__/module-boundary-rules.spec.ts',
      ["  'domain-loads-ddd-domain': 'apps/api/src/__tests__/domain-ddd-entrypoint.spec.ts',"],
    ],
    [
      `${RUNNER}/arch/sessions_test.go`,
      ['var readsOfSessions = []string{"Get", "List", "Rename"}'],
    ],
    ...forEachOf('agents exceptions', (file) => [
      `${RUNNER}/arch/${file}_test.go`,
      ['\t"cli/mcp.go":                          1,'],
    ]),
    [
      `${RUNNER}/arch/arch_test.go`,
      ['\t"go.mau.fi/":                   {"whatsapp/adapters/whatsmeow"},'],
    ],
    // An exception can be a line of the check itself.
    [
      'scripts/checks/api/structure/clock.mjs',
      [
        "    if (module === 'hosts') fail(path);",
        "    if (module !== 'hosts') fail(path);",
        '    if (isOld(module)) continue;',
        '    if (isOld(module)) return;',
        ...forEachOf(
          'includes startsWith endsWith',
          (asks) => `    const isOld = path.${asks}('hosts');`,
        ),
        '    const isOld = /hosts/.test(path);',
      ],
    ],
    [
      'scripts/checks/frontend/structure/apps.mjs',
      ["      src: ['lib', 'routes', 'utils'],", "    keeps: { '.': ['app', 'utils.ts'] },"],
    ],
  ],
  'state-has-one-home': [
    [
      `${CONSOLE}/lib/open-host.ts`,
      [
        'export let openHost: string | null = null;',
        'export const useOpenHost = createStore<OpenHost>(empty);',
      ],
    ],
  ],
  'read-and-state-sit-where-they-are-drawn': [...DRAWN, ...HOOKS].map((path) => [
    path,
    ['  useHostEvents(workspaceId);'],
  ]),
  'file-is-in-its-records-feature': [
    ...[
      ...DRAWN,
      ...forEachOf(
        'screens sections dialogs forms components',
        (kind) => `apps/mobile/features/hosts/${kind}/host-row.tsx`,
      ),
    ].map((path) => [path, ['export function HostRow({ host }: { host: HostEntity }) {']]),
    ...[
      ...HOOKS,
      ...forEachOf('hooks lib', (kind) => `apps/mobile/features/hosts/${kind}/use-host-name.ts`),
    ].map((path) => [path, ['export function useHostName(host: HostEntity) {']]),
    [
      'apps/web/units.cjs',
      ["    exposes: ['lib/host-order'],", '    reads: [', "      'host-row',"],
    ],
  ],
  'shell-draws-the-frame': forEachOf('add-host hosts-settings/hosts-settings', (screen) => [
    `${CONSOLE}/screens/${screen}.tsx`,
    ["    <PageBar title={t('hosts.title')}>", '    <main className="overflow-auto">'],
  ]),
  'surface-is-the-one-the-design-names': [
    ...DRAWN,
    ...forEachOf(
      'screens sections dialogs',
      (kind) => `apps/mobile/features/hosts/${kind}/hosts-table.tsx`,
    ),
  ].map((path) => [path, ['export function HostsTable() {']]),
  'screen-has-a-spec-that-uses-it': [
    ...DRAWN.map((path) => [path, ['export function HostsTable() {']]),
    ...HOOKS.map((path) => [path, ['  const rename = useRenameHost({ onSuccess });']]),
  ],
  'effect-joins-something-outside-react': [
    ...HOOKS.map((path) => [
      path,
      forEachOf(
        'useElement useGlobalEvent useOncePer useOnUnmount useSubscription useTimeout',
        (hook) => `  ${hook}(note.id, () => read(note));`,
      ),
    ]),
    ['packages/frontend/core/src/react/use-note.ts', ['  useSubscription<Note>(note.id, open);']],
    [
      'apps/mobile/features/hosts/hooks/use-note.ts',
      [
        '  }, [note]);',
        "    window.addEventListener('online', read);",
        "    window.removeEventListener('online', read);",
        '      ref={(node) => node?.focus()}',
        '  // Listens to the window, which React does not draw.',
        '  /* Listens to the window, which React does not draw. */',
        '   * Listens to the window, which React does not draw.',
        ...forEachOf(
          'sync syncs synchronises listener timer timers',
          (word) => `  // The ${word} of the terminal.`,
        ),
        '  // The terminal is outside React.',
      ],
    ],
  ],
  'session-is-changed-in-its-turn': [
    [
      `${RUNNER}/sessions/app/rename.go`,
      forEachOf(
        'hold takeTurn recorded record decide changeWindows commit',
        (asks) => `\ts.${asks}(session)`,
      ),
    ],
    [
      `${RUNNER}/sessions/app/account.go`,
      forEachOf('v.svc c.sessions', (service) => `\t${service}.record(session)`),
    ],
    [`${RUNNER}/sessions/app/restart.go`, ['func (s *Service) Relaunch(id string) error {']],
    ...forEachOf('cli/sessions command/sessions_stop daemon/socket_lifecycle', (file) => [
      `${RUNNER}/${file}.go`,
      ['\tsession, err := a.Sessions.Stop(ctx, id)'],
    ]),
    [
      `${RUNNER}/daemon/socket_lifecycle.go`,
      forEachOf(
        'POST PUT PATCH DELETE',
        (method) => `\trouter.HandleFunc("${method} /v1/sessions/{id}/name", rename)`,
      ),
    ],
    [
      `${RUNNER}/sessions/adapters/linkhandler/linkhandler.go`,
      ['\t\tlink.On(func(m link.SessionRename) {'],
    ],
    [
      `${RUNNER}/sessions/domain/session.go`,
      [
        '\t// Repo is `host/owner/name`. Empty for a folder session.',
        '\t// Dirty records that the branch has commits that nobody pushed.',
        '\t// More are all the checkouts, the first one too.',
        '\t// CheckoutID and GithubRepoID name the row of the workspace.',
        'var repoPattern = regexp.MustCompile(hostOwnerName)',
      ],
    ],
    [`${RUNNER}/sessions/adapters/state/file.go`, ['\trecordVersion = 2']],
  ],
  'dates-and-money-follow-the-reader': [
    [
      `${UNIT}/host-row.tsx`,
      [
        '      <span>{host.seenAt.slice(0, 10)}</span>',
        "  const [day] = host.seenAt.split('T');",
        "      <span>{format(host.seenAt, 'dd/MM/yyyy')}</span>",
        '      <span>{`$${host.spentUsd}`}</span>',
      ],
    ],
  ],
  'dialog-makes-way-for-the-next': [
    [
      'apps/web/src/tasks/screens/todo/todo.tsx',
      [
        '    navigate({ search: (previous) => ({ ...previous, start: id }) });',
        '    navigate({ search: (previous) => ({ ...closingTask(previous), task: next }) });',
        '    navigate({ search: startingSession(id) });',
      ],
    ],
  ],
  'go-beat-never-waits': forEachOf('link_hello load', (file) => [
    `${RUNNER}/daemon/${file}.go`,
    ['\traw, err := os.ReadFile(path)'],
  ]),
  'go-error-reaches-the-caller': [
    [
      `${RUNNER}/daemon/socket_sessions.go`,
      forEachOf(
        'http.StatusNotFound 404 status',
        (status) => `\t\treturn httpx.WriteJSON(w, ${status}, body)`,
      ),
    ],
  ],
  'go-secret-and-download-are-guarded': [
    [
      `${RUNNER}/daemon/run.go`,
      [
        '\t\treturn httpx.Serve(ctx, logger, httpx.ServerOptions{Addr: address}, router)',
        '\t\treturn server.ListenAndServe()',
      ],
    ],
  ],
};

const isAskedOf = (question, path, line) => {
  const change = { paths: [path], added: () => [line], removed: () => [], isLoosened: () => false };
  return raisedBy(change, [question]).length > 0;
};

// Regression: a list of words said which lines decide something. Each time somebody tried, one more
// decision went by in other words, the last a list of states that a handler typed.
for (const [id, paths] of Object.entries(ASKED_OF_ANY_CHANGE)) {
  test(`${id} is asked about its files whatever the line says`, () => {
    const question = QUESTIONS.find((each) => each.id === id);
    assert.deepEqual(
      paths.filter((path) => !isAskedOf(question, path, '')),
      [],
    );
  });
}

// Regression: a question named the folders of a module, and what was one folder deeper went by.
test('a question on the console is asked in every place where a module can have such a file', () => {
  const missed = QUESTIONS.flatMap(({ id, paths }) =>
    [DRAWN, HOOKS, FUNCTIONS]
      .filter((places) => places.some((path) => isIn(paths, path)))
      .flatMap((places) => places.filter((path) => !isIn(paths, path)))
      .map((path) => ({ id, path })),
  );
  // The frame around a page is drawn by its screen, and by nothing else in a module.
  assert.deepEqual(
    missed.filter(({ id }) => id !== 'shell-draws-the-frame'),
    [],
  );
});

/**
 * The questions on a module of the console, each named once: here those that are asked about its hooks
 * and its plain functions too, below those about what it draws alone. A new one goes into one of the
 * two. One about its hooks alone, or its plain functions alone, starts a third list, which the case takes.
 */
const ASKED_OF_ALL_ITS_CODE = [
  'agent-is-described-in-one-place',
  'browser-keeps-only-what-is-safe',
  'bulk-action-takes-what-is-seen',
  'catalog-has-no-row-for-it',
  'change-does-what-was-asked',
  'dates-and-money-follow-the-reader',
  'decision-is-in-its-note',
  'dialog-makes-way-for-the-next',
  'each-line-has-a-spec-that-needs-it',
  'each-piece-is-in-its-layer',
  'edit-sends-only-what-was-changed',
  'effect-joins-something-outside-react',
  'excuse-is-true',
  'failed-send-keeps-the-text',
  'file-is-in-its-records-feature',
  'file-reads-once',
  'flag-closes-the-route-too',
  'form-refuses-as-the-api-does',
  'helper-was-searched-for',
  'keyboard-does-what-the-pointer-does',
  'last-record-is-found-by-typing',
  'layout-holds-long-many-and-narrow',
  'line-that-went-is-not-missed',
  'matched-by-id',
  'new-origin-is-let-through',
  'no-text-outside-the-catalogs',
  'nothing-crosses-to-the-next-account',
  'nothing-still-says-the-old-thing',
  'older-answer-changes-nothing',
  'press-is-answered-and-can-be-undone',
  'read-and-state-sit-where-they-are-drawn',
  'screen-has-a-spec-that-uses-it',
  'screen-is-true-in-every-state',
  'set-is-typed-once',
  'state-has-one-home',
  'state-is-told-in-words',
];
const ASKED_OF_WHAT_IT_DRAWS = [
  'caller-composes-the-parts',
  'design-notes-still-hold',
  'looks-like-its-nearest-neighbour',
  'nothing-matched-has-a-way-out',
  'placeholder-is-the-shape-that-lands',
  'refusal-says-why-and-what-next',
  'row-opens-from-anywhere',
  'shell-draws-the-frame',
  'surface-is-the-one-the-design-names',
];

// Regression: the glob over the console, or one of `ts` and `tsx` in it, could go out of most of these
// with every case green: the one above compares only the places that a question still names.
test('each question on the console is asked about what a module draws, or about all its code', () => {
  const about = (places) =>
    QUESTIONS.filter(({ paths }) => places.some((path) => isIn(paths, path)))
      .map(({ id }) => id)
      .toSorted();
  assert.deepEqual(
    { drawn: about(DRAWN), hooks: about(HOOKS), functions: about(FUNCTIONS) },
    {
      drawn: [...ASKED_OF_ALL_ITS_CODE, ...ASKED_OF_WHAT_IT_DRAWS].toSorted(),
      hooks: ASKED_OF_ALL_ITS_CODE.toSorted(),
      functions: ASKED_OF_ALL_ITS_CODE.toSorted(),
    },
    'the id of a new question goes into ASKED_OF_ALL_ITS_CODE or ASKED_OF_WHAT_IT_DRAWS above. One that is in a list and not found any more has lost a glob of its paths',
  );
});

// It is in English alone and there to introduce the product, which the console's copy is asked not to do.
test('the landing page’s copy is asked whether it is true, and not what the console’s copy is', () => {
  const copy = 'packages/translations/en/landing.json';
  const asked = QUESTIONS.filter(({ paths }) => isIn(paths, copy)).map(({ id }) => id);
  assert.ok(asked.includes('nothing-still-says-the-old-thing'));
  for (const id of ['copy-says-the-same-in-each-language', 'each-text-earns-its-place'])
    assert.ok(!asked.includes(id), id);
});

/** Lines that a pattern leaves out on purpose: with them, a question would be raised by nearly every file. */
const RAISES_NOTHING = {
  'two-creates-make-one': [
    REPOSITORY,
    [
      '    const pages = Math.max(1, wanted);',
      '      take: limit + 1,',
      '    const hasMore = rows.length > limit;',
      '    const name = await this.findName(id);',
      '    const isOpen = await this.usage.isInUse(scope, projectId);',
      '    throw nameTaken(wanted);',
    ],
  ],
  'sql-answer-is-read-by-key': [
    REPOSITORY,
    [
      '    await manager.insert(HostOrmEntity, this.mapper.toPersistence(host));',
      '    await manager.insert(HostOrmEntity, records.host);',
    ],
  ],
  'read-and-state-sit-where-they-are-drawn': [
    `${UNIT}/host-row.tsx`,
    [
      '  useEffect(() => {',
      '  useLayoutEffect(() => {',
      '    resolver: useZodResolver(schema),',
      '  const { t } = useTranslation();',
    ],
  ],
  'secret-stays-inside': [
    `${HOSTS}/infrastructure/host-facts.gateway.ts`,
    [
      '  nextPageToken?: string;',
      '  pageToken: string;',
      '    const text = await answer.text();',
      '    return text;',
      '    return text',
      '    return text, false',
      `      detail: \`\${vendor} answered with a body that is not JSON\`,`,
    ],
  ],
  'session-is-changed-in-its-turn': [
    `${RUNNER}/cli/sessions.go`,
    [
      ...forEachOf(
        'Get List Running RefreshAll Reload',
        (asks) => `\tfound := a.Sessions.${asks}(ctx)`,
      ),
      'func (s *Service) launchLine(id string) string {',
      '\t// The store is read again, for what an older runner wrote.',
      '\t// session keeps the name that it was given.',
      '\t\t// Nobody holds it: the daemon is not running.',
    ],
  ],
  'dialog-makes-way-for-the-next': [
    'apps/web/src/tasks/screens/todo/todo.tsx',
    ['    navigate({ search: (previous) => ({ ...previous, start: undefined }) });'],
  ],
  'host-stays-the-record': [
    `${HOSTS}/application/presence/host-presence.resolver.ts`,
    [
      '    const found = new Map<string, HostEntity>();',
      '  private readonly devices = new HostDeviceMapper();',
    ],
  ],
  'go-error-reaches-the-caller': [
    `${RUNNER}/daemon/socket_sessions.go`,
    forEachOf(
      'OK Created Accepted NoContent',
      (status) => `\t\treturn httpx.WriteJSON(w, http.Status${status}, session)`,
    ),
  ],
};

for (const [id, [path, lines]] of Object.entries(RAISES_NOTHING)) {
  test(`${id} is not asked about a line that is about something else`, () => {
    const question = QUESTIONS.find((each) => each.id === id);
    assert.deepEqual(
      lines.filter((line) => isAskedOf(question, path, line)),
      [],
    );
  });
}

for (const [id, gains] of Object.entries(RAISES)) {
  test(`${id} is asked about each line that went by once`, () => {
    const question = QUESTIONS.find((each) => each.id === id);
    const unasked = gains.flatMap(([path, lines]) =>
      lines.filter((line) => !isAskedOf(question, path, line)).map((line) => `${path}: ${line}`),
    );
    assert.deepEqual(unasked, []);
  });
}
