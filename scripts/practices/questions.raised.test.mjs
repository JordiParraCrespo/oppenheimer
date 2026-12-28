/**
 * What went by once, when somebody tried to break the rules without being asked about it. A question
 * on a decision has no pattern, and is asked of each file that changes in its `paths`. Any other names
 * the lines that a file gains. Whoever takes a glob or a pattern out of a question, or gives one to a
 * question on a decision, sees here what goes by again. That each question is about files and lines
 * that are there is in `questions.test.mjs`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { questionsIn, raisedBy } from '../../.agents/hooks/verification.mjs';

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
    `${HOSTS}/host.mapper.ts`,
    'apps/api/src/config/mail.config.ts',
  ],
  'file-does-what-its-suffix-says': [
    HANDLER,
    `${HOSTS}/commands/rename-host/rename-host.http.controller.ts`,
    `${HOSTS}/queries/find-host/find-host.query-handler.ts`,
    `${HOSTS}/application/host-pairing.factory.ts`,
    `${HOSTS}/infrastructure/host-facts.gateway.ts`,
    `${HOSTS}/host.mapper.ts`,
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
  'membership-and-role-are-one-write': [
    'apps/api/src/organizations/commands/add-member/add-member.command-handler.ts',
    'apps/api/src/roles/database/role.repository.ts',
  ],
  'turn-is-decided-in-the-engine': [
    'packages/agents-sdk/src/loop/run-turn.ts',
    'apps/api/src/bots-chat/application/turns/bot-turn.ts',
  ],
  'guest-gets-only-their-own': [
    'apps/api/src/bots-chat/application/channels/channel-reply.ts',
    'apps/api/src/slack/database/slack-account.repository.ts',
  ],
  'every-client-gets-the-same-answer': [
    'packages/frontend/consumer/src/modules/hosts/host-order.ts',
    SHARED,
    'apps/cli/src/lib/session-words.ts',
    'apps/mcp/src/session-tools.ts',
  ],
  'each-piece-is-in-its-layer': [
    'apps/web/src/routes/_authenticated/hosts.tsx',
    'apps/web/src/features/hosts/sections/host-list.tsx',
    'apps/web/src/features/hosts/lib/open-host.ts',
    'apps/mobile/features/hosts/sections/host-list.tsx',
    'packages/frontend/consumer/src/modules/hosts/host-order.ts',
    'packages/frontend/web/src/layout/page-header.tsx',
    'packages/frontend/design-system/web/src/components/badge.tsx',
  ],
  'screen-is-true-in-every-state': [
    'apps/web/src/features/hosts/sections/host-list.tsx',
    'apps/mobile/app/(tabs)/index.tsx',
    'packages/frontend/consumer/src/react/hosts/use-host.ts',
  ],
  'change-reaches-every-open-screen': ['packages/frontend/consumer/src/react/hosts/use-host.ts'],
  'runner-rule-is-in-its-domain': [
    `${RUNNER}/sessions/app/service.go`,
    `${RUNNER}/sessions/adapters/tmux/tmux.go`,
    `${RUNNER}/cli/sessions.go`,
    `${RUNNER}/command/sessions_close.go`,
    `${RUNNER}/link/link.go`,
    `${RUNNER}/direct/direct.go`,
  ],
  'link-message-is-handled-in-its-context': [
    `${RUNNER}/cli/sessions.go`,
    `${RUNNER}/command/sessions_close.go`,
    'apps/runner/cmd/runner/main.go',
  ],
  'account-sees-only-its-own': [
    `${RUNNER}/command/register.go`,
    `${RUNNER}/link/link.go`,
    `${RUNNER}/sessions/app/service.go`,
  ],
  'older-runner-is-sent-only-what-it-knows': [
    'packages/shared/src/protocol/messages.ts',
    'apps/api/src/relay/infrastructure/relay.gateway.ts',
    `${RUNNER}/link/link.go`,
  ],
  'shared-go-knows-no-product': ['packages/go/ws/hub.go'],
};

/** A line for each of the words that a pattern lists. */
const forEachOf = (words, line) => words.split(' ').map(line);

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
    [GUARD, ['    await this.hosts.touch(host);']],
    [`${HOSTS}/application/host-pairing.factory.ts`, ['    await this.hosts.touch(host);']],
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
        '    switch ((error as Error).name) {',
      ],
    ],
  ],
  'two-creates-make-one': [
    [
      HANDLER,
      forEachOf(
        'Name Slug Email Title Handle',
        (what) => `    const taken = await this.hosts.findOneBy${what}(scope, wanted);`,
      ),
    ],
  ],
  'secret-stays-inside': [
    // Under a name that says nothing of a secret, a new column is all there is to see.
    [
      MIGRATION,
      forEachOf(
        'varying(64) varchar(64) text jsonb bytea',
        (type) => `        "code" ${type.replace('varying', 'character varying')} NOT NULL,`,
      ),
    ],
    [
      HANDLER,
      [
        "    const link = randomBytes(32).toString('base64url');",
        '    const pin = randomInt(PIN_MAX);',
        '    const link = crypto.getRandomValues(new Uint8Array(32));',
      ],
    ],
    [ENTITY_OF_TABLE, ['  token!: string;', '  readonly feedToken: string;']],
  ],
  'missing-setting-takes-one-feature-away': [
    ['apps/api/src/config/mail-limits.ts', ['  apiKey: z.string().optional(),']],
    ['apps/api/src/main.ts', ['  const port = process.env.PORT;']],
    ['docker/docker-compose.prod.yml', [`      MAIL_API_KEY: \${MAIL_API_KEY:?}`]],
  ],
  'shared-is-read-on-both-sides': [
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
    [
      'apps/web/src/features/hosts/components/host-row.tsx',
      ["  'use no forget';", "  'use no memo';"],
    ],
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
  ],
  'state-has-one-home': [
    [
      'apps/web/src/features/hosts/lib/open-host.ts',
      [
        'export let openHost: string | null = null;',
        'export const useOpenHost = createStore<OpenHost>(empty);',
      ],
    ],
  ],
  'read-and-state-sit-where-they-are-drawn': [
    ['apps/web/src/features/hosts/screens/hosts-screen.tsx', ['  useHostEvents(workspaceId);']],
  ],
  'effect-joins-something-outside-react': [
    [
      'apps/web/src/features/hosts/hooks/use-note.ts',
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

/** Lines that a pattern leaves out on purpose: with them, a question would be raised by nearly every file. */
const RAISES_NOTHING = {
  'read-and-state-sit-where-they-are-drawn': [
    'apps/web/src/features/hosts/sections/host-list.tsx',
    [
      '  useEffect(() => {',
      '  useLayoutEffect(() => {',
      '    resolver: useZodResolver(schema),',
      '  const { t } = useTranslation();',
    ],
  ],
  'secret-stays-inside': [
    `${HOSTS}/infrastructure/host-facts.gateway.ts`,
    ['  nextPageToken?: string;', '  pageToken: string;'],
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
