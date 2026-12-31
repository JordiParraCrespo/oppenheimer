/**
 * One file of every kind that a question on architecture is asked about, with a line that raises it.
 * A kind of file that leaves a question is a decision that nobody is asked about any more. The kinds
 * that `questions.raised.test.mjs` tries are not here again.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { questionsIn, raisedBy } from '../../.agents/hooks/verification.mjs';

const QUESTIONS = questionsIn(fileURLToPath(new URL('../..', import.meta.url)));

const API = 'apps/api/src';
const HOSTS = `${API}/hosts`;
const MIGRATION = `${API}/database/migrations/1790000000000-host.ts`;
const BOT_TOOLS = `${API}/bots-chat/application/channels/bot-telegram-tools.factory.ts`;
const RELAY_ADAPTER = `${API}/telegram/infrastructure/relay-telegram-device.adapter.ts`;
const RUNNER = 'apps/runner/internal';
const LINK_HANDLER = `${RUNNER}/ports/adapters/linkhandler/linkhandler.go`;
const FLAGS = 'packages/shared/src/feature-flags/catalog.ts';

/** Where a module of the API keeps a file of each kind. */
const FOLDERS = {
  adapter: 'infrastructure',
  'command-handler': 'commands/rename-host',
  'domain-event': 'domain/events',
  'domain-event-handler': 'application/event-handlers',
  entity: 'domain',
  errors: 'domain',
  'http.controller': 'commands/rename-host',
  'orm-entity': 'database',
  policy: 'domain',
  processor: 'infrastructure',
  'query-handler': 'queries/find-host',
  registry: 'application',
  repository: 'database',
  'request.dto': 'commands/rename-host',
  resolver: 'application',
  'response.dto': 'dtos',
};

/** A path for each of these words. */
const forEachOf = (words, path) => words.split(' ').map(path);
const kindsOf = (kinds) => forEachOf(kinds, (kind) => `${HOSTS}/${FOLDERS[kind]}/host.${kind}.ts`);
const modulesOf = (modules) => forEachOf(modules, (name) => `${API}/${name}/application/open.ts`);

/** What a client draws is a `.tsx`. */
const DRAWN = [
  'apps/web/src/hosts/components/host-name.tsx',
  'apps/mobile/features/hosts/components/host-name.tsx',
  'packages/frontend/web/src/layout/host-name.tsx',
];

/** A question without a pattern is asked about each change of its files, whatever the line says. */
const ANY = '';

/** Each question with a line that raises it, and the files that have it asked. */
const ASKED = {
  'owner-answers-about-its-rows': ['        INNER JOIN "project" ON true', kindsOf('repository')],
  'module-knows-what-it-needs': [ANY, ['apps/api/module-graph.json']],
  'empty-registry-refuses': [ANY, kindsOf('registry')],
  'answer-is-asked-fact-is-told': [
    '    this.addEvent(new HostRenamedDomainEvent(props));',
    kindsOf('command-handler domain-event-handler resolver adapter entity repository'),
  ],
  'half-done-work-is-finished': [
    '    await this.hosts.save(host);',
    kindsOf('command-handler domain-event-handler processor resolver policy repository adapter'),
  ],
  'file-does-what-its-suffix-says': [ANY, kindsOf('adapter')],
  'new-module-owns-something': ['export class HostsModule {}', [`${HOSTS}/hosts.module.ts`]],
  'new-table-has-an-owner': ['      CREATE TABLE "host" (', [MIGRATION]],
  'old-data-and-jobs-still-load': [
    '  readonly name: string;',
    [
      ...kindsOf('domain-event processor orm-entity'),
      `${API}/pull-requests/application/pull-request-sync-jobs.port.ts`,
      ...forEachOf(
        'agents automations constants permissions plan schemas scopes types',
        (folder) => `packages/shared/src/${folder}/host.ts`,
      ),
    ],
  ],
  'older-runner-is-sent-only-what-it-knows': [
    ANY,
    [...modulesOf('links'), RELAY_ADAPTER, `${RUNNER}/direct/handshake.go`, LINK_HANDLER],
  ],
  'command-to-a-host-can-come-twice': [
    '    await this.dispatch(command);',
    ['packages/shared/src/protocol/messages.ts', ...modulesOf('relay links'), LINK_HANDLER],
  ],
  'terminal-bytes-stay-whole': [
    '    this.credit += frame.credit;',
    [...modulesOf('relay links'), 'packages/go/ws/hub.go'],
  ],
  'host-stays-the-record': [
    '    await this.cache.set(key, windows);',
    [...modulesOf('relay links hosts sessions'), RELAY_ADAPTER],
  ],
  'browser-reaches-a-host-by-ticket': [
    '  const ticket = await redeem(token);',
    [...modulesOf('relay'), `${RUNNER}/direct/handshake.go`],
  ],
  'installed-client-still-works': [
    ANY,
    [
      'packages/shared/src/schemas/host.schema.ts',
      ...kindsOf('response.dto request.dto http.controller errors'),
      `${HOSTS}/application/host-list-cursor.policy.ts`,
    ],
  ],
  'tool-runs-the-use-case-of-its-route': [
    ANY,
    ['apps/mcp/src/tools/hosts.tools.ts', 'apps/cli/src/commands/hosts.ts', BOT_TOOLS],
  ],
  'scope-names-all-it-gives': [
    "  scopes: ['hosts:read'],",
    [
      ...kindsOf('http.controller'),
      BOT_TOOLS,
      'apps/mcp/src/tools/hosts.tools.ts',
      'packages/shared/src/scopes/hosts.scopes.ts',
    ],
  ],
  'next-vendor-is-one-class': [
    "  return provider === 'groq';",
    ['packages/shared/src/schemas/voice-catalog.schema.ts'],
  ],
  'provider-falls-back-by-the-rule': [
    '    return firstProviderAnswer(this.providers, ask);',
    kindsOf('policy registry resolver command-handler query-handler'),
  ],
  'missing-setting-takes-one-feature-away': [
    ANY,
    [
      '.env.example',
      'packages/backend/email/src/email-config.ts',
      `${RUNNER}/config/shell.go`,
      'apps/web/src/types/vite-env.d.ts',
      'apps/mobile/types/env.d.ts',
      ...forEachOf('auth hosts', (name) => `${API}/${name}/infrastructure/sign-in.config.ts`),
      ...forEachOf('cli/src/lib mcp/src', (folder) => `apps/${folder}/config.ts`),
    ],
  ],
  'flag-is-only-a-rollout': [ANY, [FLAGS]],
  'flag-closes-the-route-too': [
    "    type: 'boolean',",
    [
      FLAGS,
      ...forEachOf('api/src web/src mobile/lib', (app) => `apps/${app}/hosts/open-host.ts`),
      'packages/frontend/web/src/shell/lib/nav.ts',
      ...DRAWN,
    ],
  ],
  'value-lives-with-its-owner': [
    'export const HOSTS_MAX = 20;',
    ['packages/shared/src/schemas/host.schema.ts', 'packages/backend/cache/src/cache.service.ts'],
  ],
  'set-is-typed-once': [
    "export const STATES = ['open', 'closed'] as const;",
    [
      ...forEachOf('api web cli mcp extension', (app) => `apps/${app}/src/hosts/states.ts`),
      ...forEachOf('app features lib', (folder) => `apps/mobile/${folder}/hosts/states.ts`),
      'packages/shared/src/schemas/host.schema.ts',
      ...DRAWN,
    ],
  ],
  'shared-is-read-on-both-sides': [
    'export const hostSchema = z.object({ name });',
    ['packages/shared/src/schemas/host.schema.ts'],
  ],
  'every-client-gets-the-same-answer': [
    ANY,
    ['packages/frontend/core/src/modules/users/user-order.ts'],
  ],
  'open-screens-hear-of-it': [
    '    this.addEvent(new HostRenamedDomainEvent(props));',
    [
      ...kindsOf('entity repository command-handler'),
      `${API}/workspace-events/application/event-handlers/host-changes.domain-event-handler.ts`,
    ],
  ],
  'replicas-agree': [
    '  private readonly seen = new Map<string, number>();',
    [...modulesOf('hosts'), 'packages/backend/cache/src/cache.service.ts'],
  ],
  'turn-is-decided-in-the-engine': [
    ANY,
    [`${API}/bots-chat/infrastructure/claude-engine.adapter.ts`],
  ],
  'bot-is-kept-in-the-database': [
    "  await home.write('MEMORY.md', text);",
    [...modulesOf('bots bots-chat'), `${RUNNER}/host/app/bot_home.go`],
  ],
  'trigger-records-and-sessions-run': [
    '    await this.commandBus.execute(new CreateSessionCommand(props));',
    modulesOf('automations'),
  ],
  'agent-is-described-in-one-place': [
    "  if (agent === 'codex') return null;",
    [
      ...modulesOf('sessions'),
      ...forEachOf('web/src mobile/lib cli/src mcp/src', (app) => `apps/${app}/sessions/open.ts`),
      ...forEachOf('shared frontend/consumer', (name) => `packages/${name}/src/sessions/open.ts`),
      ...DRAWN,
      `${RUNNER}/sessions/app/launch.go`,
    ],
  ],
  'dependency-does-what-ours-cannot': [
    '    "zod": "^4.1.0",',
    [
      ...forEachOf('apps/api packages/shared', (folder) => `${folder}/package.json`),
      ...forEachOf('apps/runner packages/go/core', (folder) => `${folder}/go.mod`),
    ],
  ],
};

/** The questions on architecture that `questions.raised.test.mjs` tries in full. */
const TRIED_THERE = [
  'account-sees-only-its-own',
  'guest-gets-only-their-own',
  'link-message-is-handled-in-its-context',
  'membership-and-role-are-one-write',
  'port-holds-one-job',
  'rule-is-in-the-domain-once',
  'runner-rule-is-in-its-domain',
  'session-is-changed-in-its-turn',
  'shared-go-knows-no-product',
];

test('every question on architecture has its files, here or there', () => {
  const path = new URL('./questions/architecture.json', import.meta.url);
  const ids = JSON.parse(readFileSync(path, 'utf8')).map(({ id }) => id);
  assert.deepEqual(
    ids.toSorted(),
    [...Object.keys(ASKED), ...TRIED_THERE].toSorted(),
    'a new question gets a row in ASKED above: a line that raises it, and a file of every kind that it names',
  );
});

for (const [id, [line, paths]] of Object.entries(ASKED)) {
  test(`${id} is asked about every kind of file that it names`, () => {
    const question = QUESTIONS.find((each) => each.id === id);
    const isAsked = (path) => {
      const change = {
        paths: [path],
        added: () => [line],
        removed: () => [],
        isLoosened: () => false,
      };
      return raisedBy(change, [question]).length > 0;
    };
    assert.deepEqual(
      paths.filter((path) => !isAsked(path)),
      [],
    );
  });
}
