/**
 * What went by once, when somebody tried to break the rules without being asked about it: a file
 * that changes, and the lines that it gains. Whoever takes a glob or a pattern out of a question
 * sees here which of them go by again. That each question is about files and lines that are there is
 * in `questions.test.mjs`.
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
const SHARED = 'packages/shared/src/schemas/host.schema.ts';
const RUNNER = 'apps/runner/internal';

/** What a use case outside the domain may settle in one line, with no branch. */
const DECIDES = [
  '    const isMine = host.isOnline && isOwner;',
  '    const isLate = seen < limit;',
  '    const isSame = host.ownerId === userId;',
  '    const latest = runs.at(-1);',
  '    const found = hosts.find(isOnline);',
  '    const isOver = DONE.includes(state);',
  '    const isKnown = DONE.has(state);',
  '    const sum = parts.reduce(add);',
  '    const [latest] = runs;',
  '    const left = Math.max(rest, 0);',
  '    const share = used / total;',
];

/** The same, in what a repository asks the database. */
const DECIDES_IN_SQL = [
  "      .addSelect('round(host.load)')",
  '         OR "endedAt" IS NULL',
  '         AND "endedAt" IS NULL',
  '      .having(TOO_MANY)',
  "      order: { createdAt: 'DESC' },",
  '        endedAt: IsNull(),',
  '        lastSeenAt: LessThan(limit),',
  '        lastSeenAt: LessThanOrEqual(limit),',
  '        lastSeenAt: MoreThan(limit),',
  '        lastSeenAt: MoreThanOrEqual(limit),',
  '        lastSeenAt: Between(from, to),',
];

const HAS_A_DEFAULT = ["  readonly state: string = 'idle';"];

/** Each question with the files and lines that have to raise it. */
const RAISES = {
  'rule-is-in-the-domain-once': [
    [HANDLER, DECIDES],
    [REPOSITORY, DECIDES_IN_SQL],
    [`${HOSTS}/host.mapper.ts`, ['const LABELS: Record<HostState, string> = LABELS_OF;']],
    [`${HOSTS}/commands/rename-host/rename-host.command.ts`, HAS_A_DEFAULT],
    [`${HOSTS}/queries/find-host/find-host.query.ts`, HAS_A_DEFAULT],
    [REQUEST, HAS_A_DEFAULT],
    [RESPONSE, HAS_A_DEFAULT],
    [ENTITY_OF_TABLE, HAS_A_DEFAULT],
    [`${HOSTS}/application/host-usage.port.ts`, HAS_A_DEFAULT],
    [`${HOSTS}/application/host-kind.registry.ts`, HAS_A_DEFAULT],
  ],
  'every-client-gets-the-same-answer': [
    [
      'packages/frontend/consumer/src/modules/hosts/host-order.ts',
      [
        '  const isOpen = isPaired && isOnline;',
        '  const word = isOpen ? open : closed;',
        '  const isSame = host.id !== other.id;',
        '  return hosts.filter(isOnline);',
        '  return hosts.toSorted(byLastSeen);',
        '  const age = now - host.lastSeenAt.getTime() - offset;',
        '  const share = used / total;',
        '  limit: z.number().default(LIMIT),',
      ],
    ],
    [SHARED, ["  if (session.endedAt) return 'ended';"]],
    [
      'apps/cli/src/lib/session-words.ts',
      [
        "  if (session.endedAt) return 'ended';",
        '  return seen < limit;',
        '  const left = Math.max(rest);',
      ],
    ],
    ['apps/mcp/src/session-tools.ts', ["  if (session.endedAt) return 'ended';"]],
  ],
  'each-piece-is-in-its-layer': [
    ['apps/web/src/routes/_authenticated/hosts.tsx', ['  const open = hosts.filter(isOnline);']],
    [
      'apps/web/src/features/hosts/sections/host-list.tsx',
      [
        '  const latest = hosts.toSorted(byLastSeen);',
        '  return seen < limit;',
        '  const left = Math.max(rest);',
      ],
    ],
  ],
  'runner-rule-is-in-its-domain': [
    [
      `${RUNNER}/sessions/app/service.go`,
      [
        '\tif session.State == domain.Ended {',
        '\tcase domain.Ended:',
        '\tif waited > limit {',
        '\twaited := now.Sub(seen)',
        '\tconst grace = 30 * time.Second',
        '\tlatest := slices.Max(times)',
      ],
    ],
    [`${RUNNER}/sessions/adapters/tmux/tmux.go`, ['\tif waited > limit {']],
    [`${RUNNER}/cli/sessions.go`, ['\tsort.Slice(rows, byStart)']],
    [`${RUNNER}/command/sessions_close.go`, ['\tif waited > limit {']],
    [`${RUNNER}/link/link.go`, ['\tif waited > limit {']],
    [`${RUNNER}/direct/direct.go`, ['\tif waited > limit {']],
  ],
  'link-message-is-handled-in-its-context': [
    [`${RUNNER}/command/sessions_close.go`, ['func closeIdle(sessions []Session) {']],
  ],
  'account-sees-only-its-own': [
    [`${RUNNER}/command/register.go`, ['\tstore, err := pairing.Open(account)']],
  ],
  'helper-was-searched-for': [[`${HOSTS}/domain/host.entity.ts`, ['  get isStale(): boolean {']]],
  'value-lives-with-its-owner': [
    ['apps/api/src/config/mail.config.ts', ['  maxPerHour: z.coerce.number().default(60),']],
  ],
  'outside-data-is-parsed-once': [
    [
      `${HOSTS}/commands/rename-host/rename-host.http.controller.ts`,
      ['    @Request() request: IncomingMessage,', '    const { name } = request.body;'],
    ],
    [GUARD, ['    const caller = context.switchToHttp().getRequest();']],
    [SHARED, ['  facts: z.any(),']],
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
    [HANDLER, ['    const isDone = this.hosts.retire(host, manager);']],
    [
      REPOSITORY,
      ["    return manager.delete('host', { id });", '         OR "claimedUntil" < now()'],
    ],
  ],
  'row-past-the-last-is-reached': [
    [SHARED, ['  meta: pageMetaSchema,']],
    [REQUEST, ['  limit: number;']],
    [RESPONSE, ["    additionalProperties: { type: 'string' },"]],
    [REPOSITORY, ['    if (page.nextCursor === null) return rows;', '    return { rows, meta };']],
    [
      'packages/frontend/consumer/src/react/hosts/use-host.ts',
      ['  const host = hosts.find(({ id }) => id === hostId);'],
    ],
  ],
  'row-refuses-what-the-product-refuses': [
    [ENTITY_OF_TABLE, ["@Check('CHK_host_name', `length(name) > 0`)"]],
    [
      'apps/api/src/database/migrations/1790000000000-host.ts',
      ['      `ALTER TABLE "host" ADD CONSTRAINT "CHK_host_name" CHECK (length("name") > 0)`,'],
    ],
  ],
  'text-is-safe-where-it-lands': [
    [
      'apps/api/src/mail/infrastructure/mail-body.adapter.ts',
      [`    return \`<b>\${host.name}\`;`, `    return \`\${host.name}</b>\`;`],
    ],
  ],
  'matched-by-id': [[HANDLER, ['    if (NOT_OURS.includes(error.name)) return null;']]],
  'description-is-true': [
    [
      `${HOSTS}/decorators/host-read.decorator.ts`,
      ["    ApiOperation({ summary: 'Read a host' }),"],
    ],
    [RESPONSE, ['export class HostResponseDto extends createZodDto(hostSchema) {}']],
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
    [RESPONSE, ['  @ApiHideProperty()']],
    ['apps/web/src/features/hosts/components/host-row.tsx', ["  'use no forget';"]],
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
        '      ref={(node) => node?.focus()}',
        '  // Listens to the window, which React does not draw.',
      ],
    ],
  ],
};

const isAskedOf = (question, path, line) => {
  const change = { paths: [path], added: () => [line], removed: () => [], isLoosened: () => false };
  return raisedBy(change, [question]).length > 0;
};

for (const [id, gains] of Object.entries(RAISES)) {
  test(`${id} is asked about each line that went by once`, () => {
    const question = QUESTIONS.find((each) => each.id === id);
    const unasked = gains.flatMap(([path, lines]) =>
      lines.filter((line) => !isAskedOf(question, path, line)).map((line) => `${path}: ${line}`),
    );
    assert.deepEqual(unasked, []);
  });
}
