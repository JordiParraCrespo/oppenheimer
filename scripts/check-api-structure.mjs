#!/usr/bin/env node
/**
 * The API module contract, checked. `apps/api` is a Domain-Driven Hexagon, and
 * a hexagon only holds if every module is cut the same way — otherwise the
 * layer a file belongs to becomes a matter of taste, and taste drifts.
 *
 * One shape, for every module, with no empty directories: a directory is
 * required only once it has something to hold, but what it may hold, and what
 * that file may be called, is fixed.
 *
 *  - a module's root carries its wiring and nothing else: the module, its DI
 *    tokens, its CASL resource
 *  - a mapper is in the layer it serves: the one that reads and writes rows in
 *    database/, the one that builds the answer in dtos/, a vendor's in
 *    infrastructure/
 *  - a module too large to read holds smaller ones in its `modules/`, each cut
 *    like any other and holding none itself
 *  - every other file lives in one of the layer directories below, and its
 *    name says which layer it is in
 *  - a use case is a directory under commands/ or queries/, and every file in
 *    it is named after it, and so is its controller's class
 *  - there is no services/ bucket: a thing is domain logic, a port, an
 *    adapter, or a use case
 *  - an HTTP route is declared in a use-case controller, never anywhere else
 *  - a controller dispatches and maps; a handler orchestrates. Both have caps
 *  - a mapper translates between shapes and builds nothing of the domain's:
 *    it imports no domain event, and it has a cap too
 *  - a response DTO is built in a mapper: nowhere else constructs one or
 *    casts a value into one
 *  - a GET that answers a bare array names what keeps it small; a list the
 *    workspace grows is paged
 *  - time is worked out with `Time` and `Duration`: a raw `Date.now()` is read
 *    only in the files named here, and never added to or subtracted from
 *
 * Run: pnpm check:api-structure
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INNER, modulesIn } from '../packages/tsconfig/depcruise/api-modules.cjs';

// `fileURLToPath`, not `new URL(...).pathname`: a pathname is URL-encoded, so a
// checkout under a directory with a space in it resolves to `/Macintosh%20SSD/...`
// and every `readdirSync` below it fails — or, worse, still relativises, and the
// paths silently match nothing they are compared against.
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const API_SRC = join(root, 'apps/api/src');

/**
 * The tree being checked, and what paths are reported relative to. Both are the
 * repository by default; the test suite points them at a fixture instead.
 */
let srcDir = API_SRC;
let reportRoot = root;
/**
 * A problem is identified by the file it is about and the *kind* of breach,
 * not by the sentence describing it. The prose is output; `(path, kind)` is
 * what the ledger below keys on, so rewording a message never silences a
 * violation and never turns a paid-off one into a false alarm.
 */
let errors = [];
const fail = (path, kind, message) => errors.push({ path, kind, message });

const CONTROLLER_LINE_CAP = 110;
const HANDLER_LINE_CAP = 120;
const MAPPER_LINE_CAP = 300;

/**
 * A response DTO assembled where it is not mapped: `new FooResponseDto()`, or a
 * value forced into one with `as`/`satisfies`. The mapper is where a response
 * is built; anywhere else, the shape drifts from what `toResponse` answers.
 */
const RESPONSE_DTO_BUILT =
  /\bnew\s+[A-Z]\w*ResponseDto\s*\(|\b(?:as|satisfies)\s+[A-Z]\w*ResponseDto\b/;
const MAY_BUILD_RESPONSE = /(\.mapper\.ts|\.dto\.ts|\.spec\.ts|\/__tests__\/.*)$/;
/** An import of a domain event class: `…/domain/events/<name>.domain-event`. */
const DOMAIN_EVENT_IMPORT = /^\s*import\s[^;]*?from\s+['"][^'"]*\.domain-event['"]/m;

/**
 * The layer directories a module may have, each with the file names it may
 * hold and the sub-directories it may nest. `files` are matched against the
 * basename; a directory with no entry here does not exist as far as the
 * contract is concerned (but `modules/`, which holds modules and no layer:
 * `checkInner`), except in a `grouped` layer: that one may also sort its files
 * into folders named for a capability, one level deep, each holding what the
 * layer itself may hold.
 */
const LAYERS = {
  domain: {
    what: 'the pure domain: aggregates, value objects, domain events, errors, and the rules and types that need nothing but them',
    files: [
      /\.entity\.ts$/,
      /\.errors\.ts$/,
      /\.policy\.ts$/,
      /\.factory\.ts$/,
      /\.types\.ts$/,
      // A table of facts and nothing that decides: what a policy reads, apart from it.
      /\.data\.ts$/,
    ],
    grouped: true,
    dirs: {
      'value-objects': { files: [/\.value-object\.ts$/] },
      events: { files: [/\.domain-event\.ts$/] },
      prompts: {
        what: 'the words a model is told: prose in *.md, and the prompts.gen.ts generated from it (pnpm --filter @oppenheimer/api generate:prompts)',
        files: [/\.md$/, /^prompts\.gen\.ts$/],
        // A folder says where its words are sent (system/, turn/, wake/, jobs/, tools/); it holds prose and nothing else.
        nested: {
          what: 'prose in *.md, in a folder named for where the words are sent',
          files: [/\.md$/],
        },
      },
      __tests__: { files: [/\.spec\.ts$/] },
    },
  },
  database: {
    what: 'persistence: the ORM model, the repository port, its TypeORM adapter, and the *.mapper.ts between rows and the domain',
    files: [/\.orm-entity\.ts$/, /\.repository\.port\.ts$/, /\.repository\.ts$/, /\.mapper\.ts$/],
    dirs: {
      __tests__: { files: [/\.spec\.ts$/] },
      // The module's own migrations (apps/api/src/config/migration-paths.ts).
      migrations: {
        files: [/^\d{13}-[A-Z][A-Za-z]*\.ts$/],
        what: 'migrations: <13-digit timestamp>-<Name>.ts',
      },
    },
  },
  infrastructure: {
    what: 'outbound adapters for everything that is not the database: the port, its adapter, the *.mapper.ts that reads what the other system answers, and the wiring it needs',
    files: [
      /\.port\.ts$/,
      /\.adapter\.ts$/,
      /\.gateway\.ts$/,
      /\.mapper\.ts$/,
      /\.processor\.ts$/,
      /\.config\.ts$/,
      /\.util\.ts$/,
      /\.types\.ts$/,
    ],
    dirs: { __tests__: { files: [/\.spec\.ts$/] } },
  },
  commands: { slices: 'command' },
  queries: { slices: 'query' },
  application: {
    what: 'the work that needs ports but is not a use case: a *.factory.ts that builds something from them, a *.policy.ts that asserts a rule with them, a *.resolver.ts that answers what a request acts on, a *.registry.ts that collects what other modules contribute — and the *.port.ts another module injects one of them through',
    files: [/\.factory\.ts$/, /\.policy\.ts$/, /\.resolver\.ts$/, /\.registry\.ts$/, /\.port\.ts$/],
    grouped: true,
    dirs: {
      'event-handlers': {
        what: 'what reacts to a domain event after it is committed',
        files: [/\.domain-event-handler\.ts$/],
      },
      __tests__: { files: [/\.spec\.ts$/] },
    },
  },
  dtos: {
    what: 'the response contracts this module publishes, and the *-response.mapper.ts that builds them',
    files: [/\.response\.dto\.ts$/, /-response\.mapper\.ts$/],
    dirs: {},
  },
  guards: {
    what: 'inbound adapters that admit or refuse a request',
    files: [/\.guard\.ts$/],
    dirs: { __tests__: { files: [/\.spec\.ts$/] } },
  },
  decorators: {
    what: 'inbound adapters that read a request or attach route metadata',
    files: [/\.decorator\.ts$/],
    dirs: { __tests__: { files: [/\.spec\.ts$/] } },
  },
  interceptors: {
    what: 'inbound adapters that wrap a request',
    files: [/\.interceptor\.ts$/],
    dirs: { __tests__: { files: [/\.spec\.ts$/] } },
  },
  probes: {
    what: 'liveness, readiness and capability probes — endpoints that report on the process itself and will never dispatch on the bus',
    files: [/\.probe\.controller\.ts$/, /\.indicator\.ts$/],
    dirs: { __tests__: { files: [/\.spec\.ts$/] } },
  },
  __tests__: {
    what: "tests for the module's own wiring, and the helpers its specs share (*.spec-support.ts)",
    files: [/\.spec\.ts$/, /\.spec-support\.ts$/],
    dirs: {},
  },
};

const ROOT_FILES = [
  { pattern: /\.module\.ts$/, what: 'the NestJS module' },
  { pattern: /\.di-tokens\.ts$/, what: 'the injection tokens the ports are bound to' },
  { pattern: /\.resource\.ts$/, what: 'the CASL resource this module owns' },
];

/**
 * The modules whose mappers are still at their root, by their path under `src/`.
 * A module leaves the list when its mappers move into the layers they serve, and
 * none joins it: a module that is not here has no mapper at its root.
 */
const ROOT_MAPPERS = [
  'admin',
  'analytics',
  'api-tokens',
  'artifacts',
  'auth',
  'authz',
  'automations',
  'bots',
  'bots-chat',
  'bots-chat/modules/places',
  'calendar',
  'cloud-agents',
  'feature-flags',
  'github',
  'health',
  'hosts',
  'inbound-events',
  'inbox',
  'mail',
  'organizations',
  'profile',
  'pull-requests',
  'queue',
  'roles',
  'sessions',
  'slack',
  'tasks',
  'telegram',
  'users',
  'voice',
  'whatsapp',
];

/**
 * Directory names that used to mean "somewhere to put this", each with the
 * question the contract asks instead.
 */
const DISSOLVED_DIRS = {
  services:
    'a service is not a layer. Pure rules go in domain/ as a *.policy.ts or *.factory.ts; a call to something outside the process is a port plus an adapter in infrastructure/; anything a route reaches is a use case under commands/ or queries/',
  entities:
    'a persistence model is database/*.orm-entity.ts and a domain entity is domain/*.entity.ts — which one it is has to be visible from its path',
  dto: 'response contracts go in dtos/; a request DTO belongs to the use-case slice that receives it',
  utils:
    'a helper belongs to the layer that needs it — infrastructure/*.util.ts, or domain/ if it is a rule',
  helpers:
    'a helper belongs to the layer that needs it — infrastructure/*.util.ts, or domain/ if it is a rule',
  common: 'nothing is common to a module; name the layer it belongs to',
  types:
    'a type lives with the thing it describes, or in @oppenheimer/shared when two sides need it',
  interfaces:
    'an interface that the inside depends on is a port: database/*.repository.port.ts or infrastructure/*.port.ts',
  constants: 'a constant lives with the thing it configures',
  models: 'a persistence model is database/*.orm-entity.ts; a domain model is domain/*.entity.ts',
  providers: 'a provider is registered in the module and defined in the layer it belongs to',
  controllers:
    'a controller belongs to the one use case it serves, under commands/<use-case>/ or queries/<use-case>/',
};

const HTTP_METHOD = /^\s*@(Get|Post|Put|Patch|Delete|All|Head|Options)\s*\(/m;

const CONTROLLER_CLASS = /^@Controller\([\s\S]*?^export class (\w+)/m;

/**
 * Whether a controller has the words of its slice in their order. Where another module took that
 * name, it has its own module's in it: `FindAuthzCatalogHttpController` in `find-catalog`.
 */
const isNamedAfterSlice = (name, slice) =>
  new RegExp(`^${slice.replaceAll('-', '.*')}.*HttpController$`, 'i').test(name);

/** A response declared as a bare array: `type: [FooResponseDto]`. */
const RESPONSE_DECORATOR = /@Api(?:Ok)?Response\s*\(/g;
const DECLARES_ARRAY = /\btype:\s*\[|\bisArray:\s*true\b|\btype:\s*['"]array['"]/;
/** What a list route says when it answers a bare array: what keeps the array small. */
const BOUNDED_NOTE = /^\s*\/\/\s*Bounded:\s*(.*)$/;

/**
 * A `@Get` route that answers a bare array, and does not say why it cannot grow.
 *
 * A list the workspace grows is paged by the API (`PaginatedResponseDto`: a
 * limit and a page or cursor in, `meta.total` out). A bare array is right only
 * when something keeps it small, and the route names it on a
 * `// Bounded: <why>` line among its decorators: a cap enforced on write, a
 * catalog in code, a vendor's own page. Why: the Analytics sessions table drew
 * a pager over a list the API sent whole and capped at 500, so it looked paged
 * and was not, and nothing said so until a person counted the rows.
 *
 * Returns one problem per route, as `{ line, reason }`; a note with no reason
 * is a problem too.
 */
export function unboundedListRoutes(source) {
  const lines = source.split('\n');
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*@Get\s*\(/.test(lines[i])) continue;
    // The route's decorators: up to the member above (its closing brace) or the
    // class line, and down to the method they decorate.
    let start = i;
    while (start > 0 && !/^\s{0,2}\}\s*$|^\s*(export\s+)?class\s/.test(lines[start - 1])) start--;
    let end = i;
    while (
      end < lines.length - 1 &&
      !/^\s{0,2}(?:(?:public|async)\s+)*[A-Za-z_]\w*\s*\(/.test(lines[end + 1])
    )
      end++;
    const block = lines.slice(start, end + 1).join('\n');
    const array = arrayResponseAt(block);
    if (array === -1) continue;
    const line = start + 1 + block.slice(0, array).split('\n').length - 1;
    const note = lines
      .slice(start, end + 1)
      .map((text) => BOUNDED_NOTE.exec(text))
      .find(Boolean);
    if (!note) found.push({ line, reason: null });
    else if (note[1].trim().length < 12) found.push({ line, reason: note[1].trim() });
  }
  return found;
}

/** Where in `block` a response decorator declares an array (`type: [X]`, `isArray: true`), or -1. */
function arrayResponseAt(block) {
  for (const match of block.matchAll(RESPONSE_DECORATOR)) {
    let depth = 1;
    let j = match.index + match[0].length;
    while (j < block.length && depth > 0) {
      if (block[j] === '(') depth++;
      else if (block[j] === ')') depth--;
      j++;
    }
    if (DECLARES_ARRAY.test(block.slice(match.index, j))) return match.index;
  }
  return -1;
}

/** The array answers as it always has, for readers older than the page served beside it. */
const LIST_DEBT =
  '; paged at the same path with /page, the array kept until no older reader is left';

/**
 * Known violations, waiting on a refactor. Each entry names one file, one
 * *kind* of breach (see `errors` above), and the reason it is still owed: what
 * the file holds that is not mapping, or what the split is waiting for. An
 * entry without a reason is itself an error.
 *
 * Nothing else in these modules is excused, a new violation in them still
 * fails, and an entry that stops matching is itself an error: the list cannot
 * outlive the debt it describes. Adding an entry deserves the same scrutiny as
 * deleting a rule.
 */
const LEDGER = [
  {
    path: 'apps/api/src/bots-chat/queries/find-workspace-bot-approvals/find-workspace-bot-approvals.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `pending cards are one per bot, but any other status is a history cut at WORKSPACE_BOT_APPROVALS_MAX and the older ones cannot be listed${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/bots-chat/queries/find-workspace-bot-notices/find-workspace-bot-notices.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `one notice per bot, and a workspace's bots are not capped${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/inbox/queries/find-inbox-marks/find-inbox-marks.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `cut at the newest INBOX_MARKS_MAX (1,000); an older mark is reached only by key${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/admin/queries/list-user-sessions/list-user-sessions.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `every sign-in adds a session row, limited only by its expiry${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/api-tokens/queries/find-api-tokens/find-api-tokens.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      'active tokens are capped at 50 on write, but spent ones are cut at 50 (INACTIVE_TOKENS_LISTED) and the older ones cannot be listed' +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/bots/queries/find-bot-memory/find-bot-memory.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      "a bot's own facts stop at 500, but the list adds the person facts of every bot the owner made, and bots are not capped" +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/calendar/queries/find-calendar-events/find-calendar-events.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `the window is at most 62 days, but nothing caps the events in it${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/cloud-agents/queries/find-cloud-agent-repositories/find-cloud-agent-repositories.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      "the vendor's repository list grows with the person's GitHub, and whether it caps its answer is unknown" +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/feature-flags/queries/find-flag-segments/find-flag-segments.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `operators create segments with no cap${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/github/queries/find-github-token-reads/find-github-token-reads.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      "the repositories of every token a person added, tokens uncapped, each token's list cut at 1,000" +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/github/queries/find-github-tokens/find-github-tokens.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no cap on the GitHub tokens a person adds${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/github/queries/find-installations/find-installations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no cap on GitHub App installations per workspace${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/hosts/queries/find-hosts/find-hosts.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no cap on paired hosts, and include=unpaired adds every unpaired one${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/hosts/queries/find-pairing-tokens/find-pairing-tokens.http.controller.ts',
    kind: 'list-route-unbounded',
    reason:
      'the cap counts unspent tokens only; spent, expired and revoked ones are listed and never purged' +
      LIST_DEBT,
  },
  {
    path: 'apps/api/src/organizations/queries/list-my-invitations/list-my-invitations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `pending invitations from any number of organizations, and anyone can create one${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-my-workspaces/list-my-workspaces.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `the caller's teams across every organization they belong to${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-organization-invitations/list-organization-invitations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `no invitationLimit is set, and Better Auth's default was not confirmed${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-organizations/list-organizations.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `allowUserToCreateOrganization with no organizationLimit${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/organizations/queries/list-workspaces/list-workspaces.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `teams are enabled with no maximumTeams${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/profile/queries/find-sessions/find-sessions.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `every unexpired session of the person, no cap${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/roles/queries/find-user-roles/find-user-roles.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `custom roles have no cap and an assignment has no maximum${LIST_DEBT}`,
  },
  {
    path: 'apps/api/src/slack/queries/find-slack-accounts/find-slack-accounts.http.controller.ts',
    kind: 'list-route-unbounded',
    reason: `one Slack account per bot, and bots are not capped${LIST_DEBT}`,
  },
];

/**
 * The files that read `Date.now()`, each with why `Time` is not the better
 * read there. A file is listed for reading an instant, never for arithmetic.
 */
const IN_MEMORY = 'epoch numbers it keeps in memory and compares';
const HANDS_ON = 'reads one instant and hands it to a rule that takes `now` as a number';
const CLOCK_READS = {
  'analytics/application/session-tab-sources.resolver.ts': HANDS_ON,
  'analytics/queries/find-limit-analytics/find-limit-analytics.query-handler.ts': HANDS_ON,
  'auth/infrastructure/better-auth-session-cache.adapter.ts':
    'one instant shared by a comparison and a `Time` made from it',
  'auth/infrastructure/device-sessions.adapter.ts': 'compares an expiry',
  'bots-chat/application/sessions/bot-session-watch.resolver.ts':
    'one instant shared by the watch and a `Time` made from it',
  'bots/infrastructure/openai-chatgpt-auth.adapter.ts': HANDS_ON,
  'database/new-migration.ts': "a migration's name carries the epoch milliseconds",
  'feature-flags/application/event-handlers/flag-configuration-changed.domain-event-handler.ts':
    "stands in for an event's missing epoch timestamp",
  'github/application/credentials/github-user-grant.resolver.ts': 'compares an expiry',
  'github/infrastructure/github-rest.adapter.ts':
    "a JWT's claims and GitHub's `expires_in` are in seconds",
  'outbox/infrastructure/backlog-metrics.adapter.ts': 'Prometheus takes epoch seconds',
  'queue/infrastructure/bull-board.util.ts': IN_MEMORY,
  'relay/infrastructure/browser-attach.gateway.ts': IN_MEMORY,
  'relay/infrastructure/coalescing-sender.util.ts': IN_MEMORY,
  'relay/infrastructure/preview-proxy.gateway.ts': IN_MEMORY,
  'relay/infrastructure/telegram-link.processor.ts': IN_MEMORY,
  'relay/infrastructure/whatsapp-link.processor.ts': IN_MEMORY,
  'sessions/application/activity/session-interaction.resolver.ts': IN_MEMORY,
  'sessions/application/event-handlers/session-wake-requested.domain-event-handler.ts': HANDS_ON,
  'throttling/infrastructure/redis-auth-failure-limiter.adapter.ts': IN_MEMORY,
};

const CLOCK_READ = String.raw`(?:Date\s*\.\s*now\s*\(\s*\)|new\s+Date\s*(?:\(\s*\))?\s*\.\s*(?:getTime|valueOf)\s*\(\s*\))`;
/** Dividing by a thousand is how epoch seconds are written, so it is no arithmetic. */
const CLOCK_ARITHMETIC = new RegExp(
  String.raw`${CLOCK_READ}\s*(?:[-+*%]|/(?!\s*1_?000\b))|[-+*/%]\s*${CLOCK_READ}`,
);
const CLOCK_READS_ONE = new RegExp(CLOCK_READ);

/** Blank comments: prose may name `Date.now()`, and ` * Date.now()` is no product. */
const withoutComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

const tsFiles = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile());
const subDirs = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
const lineCount = (path) => readFileSync(path, 'utf8').split('\n').length;
const rel = (path) => relative(reportRoot, path);

function* walk(dir, leftOut) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (path === leftOut) continue;
    if (entry.isDirectory()) yield* walk(path, leftOut);
    else yield path;
  }
}

/** A directory that exists but holds no file is a placeholder, not a layer. */
function requireNonEmpty(dir, label) {
  const hasFile = [...walk(dir)].length > 0;
  if (!hasFile) {
    fail(
      label,
      'empty-directory',
      `${label}: empty. A directory appears once it has something to hold — delete it`,
    );
    return false;
  }
  return true;
}

function checkFiles(dir, label, patterns, hint) {
  for (const entry of tsFiles(dir)) {
    if (entry.name === 'index.ts') {
      fail(
        `${label}/index.ts`,
        'barrel-file',
        `${label}/index.ts: no barrels inside a module — importers name the file they need`,
      );
      continue;
    }
    if (!patterns.some((pattern) => pattern.test(entry.name))) {
      fail(
        `${label}/${entry.name}`,
        'file-name-not-admitted',
        `${label}/${entry.name}: not a name ${label.split('/').pop()}/ admits. It holds ${hint}`,
      );
    }
  }
}

/** commands/<use-case>/ and queries/<use-case>/: the vertical slice. */
function checkSlices(dir, label, kind) {
  const [message, handler] =
    kind === 'command'
      ? ['.command.ts', '.command-handler.ts']
      : ['.query.ts', '.query-handler.ts'];
  const allowed =
    kind === 'command'
      ? ['.command.ts', '.command-handler.ts', '.http.controller.ts', '.request.dto.ts']
      : ['.query.ts', '.query-handler.ts', '.http.controller.ts', '.request.dto.ts'];

  for (const entry of tsFiles(dir)) {
    fail(
      `${label}/${entry.name}`,
      'loose-file-in-slice-root',
      `${label}/${entry.name}: ${label.split('/').pop()}/ holds one directory per use case, not files. Move it into ${label}/<use-case>/`,
    );
  }

  for (const slice of subDirs(dir)) {
    const sliceDir = join(dir, slice.name);
    const sliceLabel = `${label}/${slice.name}`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slice.name)) {
      fail(
        sliceLabel,
        'slice-name-not-kebab',
        `${sliceLabel}: a use case is named in kebab-case after what it does (verb first)`,
      );
    }
    if (!requireNonEmpty(sliceDir, sliceLabel)) continue;

    const names = tsFiles(sliceDir).map((e) => e.name);
    const has = (suffix) => names.includes(`${slice.name}${suffix}`);
    // A message and its handler come as a pair; either alone is a dead end.
    if (has(message) && !has(handler)) {
      fail(
        sliceLabel,
        'message-without-handler',
        `${sliceLabel}: has ${slice.name}${message} but no ${slice.name}${handler} to handle it`,
      );
    }
    if (has(handler) && !has(message)) {
      fail(
        sliceLabel,
        'handler-without-message',
        `${sliceLabel}: has ${slice.name}${handler} but no ${slice.name}${message} for it to handle`,
      );
    }
    // A slice is a use case: it is reached over HTTP, or it is the handler
    // something else dispatches. A slice that is neither is unreachable.
    if (!has('.http.controller.ts') && !has(handler)) {
      fail(
        sliceLabel,
        'unreachable-slice',
        `${sliceLabel}: neither a controller nor a handler — nothing can reach this slice. A controller-only slice is one that dispatches another slice's ${message.slice(1, -3)}`,
      );
    }
    for (const name of names) {
      const suffix = allowed.find((s) => name.endsWith(s));
      if (!suffix) {
        fail(
          `${sliceLabel}/${name}`,
          'file-not-in-slice-contract',
          `${sliceLabel}/${name}: a ${kind} slice holds only ${allowed.join(', ')} (and __tests__/)`,
        );
        continue;
      }
      if (name !== `${slice.name}${suffix}`) {
        fail(
          `${sliceLabel}/${name}`,
          'file-not-named-after-slice',
          `${sliceLabel}/${name}: every file in a slice is named after the slice — expected ${slice.name}${suffix}`,
        );
      }
    }

    for (const sub of subDirs(sliceDir)) {
      if (sub.name !== '__tests__') {
        fail(
          `${sliceLabel}/${sub.name}`,
          'slice-not-flat',
          `${sliceLabel}/${sub.name}: a slice is flat; its only sub-directory is __tests__/`,
        );
        continue;
      }
      checkFiles(join(sliceDir, '__tests__'), `${sliceLabel}/__tests__`, [/\.spec\.ts$/], 'specs');
    }
  }
}

/**
 * A name a layer's files may be sorted under: what they are about, in
 * kebab-case. A bucket or a layer's name says nothing of that, and a name some
 * layer keeps for a kind of file (`events`, `prompts`) means that kind
 * wherever it stands: other checks skip or pick files by it.
 */
function isCapability(name) {
  const kept = Object.values(LAYERS).some((layer) => layer.dirs && name in layer.dirs);
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && !DISSOLVED_DIRS[name] && !LAYERS[name] && !kept;
}

function checkLayer(dir, label, spec) {
  checkFiles(dir, label, spec.files, spec.what);
  for (const sub of subDirs(dir)) {
    const subSpec = spec.dirs[sub.name];
    const subLabel = `${label}/${sub.name}`;
    if (!subSpec && spec.grouped && isCapability(sub.name)) {
      const groupDir = join(dir, sub.name);
      if (!requireNonEmpty(groupDir, subLabel)) continue;
      checkFiles(groupDir, subLabel, spec.files, spec.what);
      for (const deeper of subDirs(groupDir)) {
        fail(
          `${subLabel}/${deeper.name}`,
          'layer-too-deep',
          `${subLabel}/${deeper.name}: a capability folder holds files and no folders`,
        );
      }
      continue;
    }
    if (!subSpec) {
      const allowed = Object.keys(spec.dirs);
      fail(
        subLabel,
        'layer-dir-not-admitted',
        `${subLabel}: ${label.split('/').pop()}/ nests ${allowed.length ? allowed.join(', ') : 'nothing'} and nothing else`,
      );
      continue;
    }
    if (!requireNonEmpty(join(dir, sub.name), subLabel)) continue;
    checkFiles(join(dir, sub.name), subLabel, subSpec.files, subSpec.what ?? spec.what);
    for (const deeper of subDirs(join(dir, sub.name))) {
      const deeperLabel = `${subLabel}/${deeper.name}`;
      if (!subSpec.nested) {
        fail(
          deeperLabel,
          'layer-too-deep',
          `${deeperLabel}: the layer directories are two deep at most`,
        );
        continue;
      }
      const deeperDir = join(dir, sub.name, deeper.name);
      if (!requireNonEmpty(deeperDir, deeperLabel)) continue;
      checkFiles(deeperDir, deeperLabel, subSpec.nested.files, subSpec.nested.what);
      for (const deepest of subDirs(deeperDir)) {
        fail(
          `${deeperLabel}/${deepest.name}`,
          'layer-too-deep',
          `${deeperLabel}/${deepest.name}: ${sub.name}/ nests one level of folders and no more`,
        );
      }
    }
  }
}

/**
 * A mapper translates: domain ↔ persistence ↔ response, and an adapter's shape
 * into domain input. What the domain decides — the entries a request owes a
 * log, the events an aggregate raises — is built in the domain, so a mapper
 * imports no domain event. And it has a cap, because a mapper past it has
 * started holding rules.
 */
function checkMapper(file) {
  const source = readFileSync(file, 'utf8');
  const lines = lineCount(file);
  if (lines > MAPPER_LINE_CAP) {
    fail(
      rel(file),
      'mapper-over-cap',
      `${rel(file)}: ${lines} lines; a mapper translates between shapes (cap ${MAPPER_LINE_CAP}). Rules and builders belong in domain/, and a member table can have a mapper of its own`,
    );
  }
  if (DOMAIN_EVENT_IMPORT.test(source)) {
    fail(
      rel(file),
      'mapper-imports-domain-event',
      `${rel(file)}: imports a domain event. A mapper maps; the aggregate raises its events and the domain builds what it owes (domain/*.entity.ts or *.factory.ts)`,
    );
  }
}

/** Whether the module of this name is inside another one, and so holds none itself. */
const isInner = (name) => name.includes(`/${INNER}/`);

/** The `modules/` of a module: what is in it is a module, and is checked as one. */
function checkInner(dir, label, holder) {
  if (isInner(holder)) {
    fail(
      label,
      'module-too-deep',
      `${label}: a module inside another holds none itself. Put it beside this one, in the ${INNER}/ around both`,
    );
    return;
  }
  if (!requireNonEmpty(dir, label)) return;
  for (const { name } of tsFiles(dir)) {
    fail(
      `${label}/${name}`,
      'loose-file-among-modules',
      `${label}/${name}: ${INNER}/ holds modules, one directory each, and no files`,
    );
  }
}

/**
 * Checks one module, by its path under `src/`. What another module inside it holds is that one's.
 * `rootMappers` says whether its mappers may still be at its root (`ROOT_MAPPERS`).
 */
function checkModule(name, rootMappers) {
  const moduleDir = join(srcDir, name);
  const label = `${relative(reportRoot, srcDir)}/${name}`;
  const inner = join(moduleDir, INNER);

  // Root: the module's wiring, and nothing that belongs to a layer.
  const rootFiles = tsFiles(moduleDir).map((e) => e.name);
  const moduleFiles = rootFiles.filter((f) => f.endsWith('.module.ts'));
  if (moduleFiles.length === 0) {
    fail(
      label,
      'no-module-file',
      `${label}: no *.module.ts — a directory under src/ or in a module's ${INNER}/ is a module or it is not a directory`,
    );
  } else if (moduleFiles.length > 1) {
    fail(
      label,
      'multiple-module-files',
      `${label}: ${moduleFiles.join(', ')} — one module per directory; split it or merge them`,
    );
  }
  if (rootMappers && !rootFiles.some((file) => file.endsWith('.mapper.ts'))) {
    fail(
      label,
      'stale-root-mappers',
      `ROOT_MAPPERS: ${name} has no mapper at its root any more — delete its entry in scripts/check-api-structure.mjs`,
    );
  }
  for (const file of rootFiles) {
    if (file.endsWith('.mapper.ts')) {
      if (rootMappers) continue;
      fail(
        `${label}/${file}`,
        'mapper-at-module-root',
        `${label}/${file}: a mapper is in the layer it serves. The one between rows and the domain is database/*.mapper.ts, the one that builds the answer is dtos/*-response.mapper.ts, and the one that reads a vendor's answer is infrastructure/*.mapper.ts`,
      );
      continue;
    }
    if (ROOT_FILES.some(({ pattern }) => pattern.test(file))) continue;
    if (file.endsWith('.mappers.ts')) {
      fail(
        `${label}/${file}`,
        'plural-mappers-file',
        `${label}/${file}: one mapper per aggregate, named for it and in the layer it serves — database/${file.replace(/\.mappers\.ts$/, '.mapper.ts')}, not a bag of functions`,
      );
    } else if (file.endsWith('.service.ts')) {
      fail(
        `${label}/${file}`,
        'service-at-module-root',
        `${label}/${file}: a module has no service. Each thing it does is a use case under commands/<use-case>/ or queries/<use-case>/; what it calls out to is a port plus an adapter in infrastructure/`,
      );
    } else if (file.endsWith('.controller.ts')) {
      fail(
        `${label}/${file}`,
        'controller-at-module-root',
        `${label}/${file}: a controller serves exactly one use case and lives with it, as commands/<use-case>/<use-case>.http.controller.ts`,
      );
    } else {
      fail(
        `${label}/${file}`,
        'unknown-root-file',
        `${label}/${file}: a module root carries only ${ROOT_FILES.map(({ pattern }) => `*${pattern.source.replace(/\\\./g, '.').replace(/\$$/, '')}`).join(', ')}. Everything else names the layer it is in`,
      );
    }
  }

  for (const sub of subDirs(moduleDir)) {
    const subLabel = `${label}/${sub.name}`;
    if (sub.name === INNER) {
      checkInner(inner, subLabel, name);
      continue;
    }
    const dissolved = DISSOLVED_DIRS[sub.name];
    if (dissolved) {
      fail(subLabel, 'dissolved-directory', `${subLabel}: ${dissolved}`);
      continue;
    }
    const spec = LAYERS[sub.name];
    if (!spec) {
      fail(
        subLabel,
        'not-a-layer',
        `${subLabel}: not a layer. A module holds ${Object.keys(LAYERS).join(', ')}${isInner(name) ? '' : `, and smaller modules in ${INNER}/`}`,
      );
      continue;
    }
    if (!requireNonEmpty(join(moduleDir, sub.name), subLabel)) continue;
    if (spec.slices) checkSlices(join(moduleDir, sub.name), subLabel, spec.slices);
    else checkLayer(join(moduleDir, sub.name), subLabel, spec);
  }

  // Routes, and the caps that keep a controller a controller.
  for (const file of walk(moduleDir, inner)) {
    if (!file.endsWith('.ts')) continue;
    if (file.endsWith('.mapper.ts')) checkMapper(file);
    const source = readFileSync(file, 'utf8');
    if (!MAY_BUILD_RESPONSE.test(file) && RESPONSE_DTO_BUILT.test(source)) {
      fail(
        rel(file),
        'response-dto-outside-mapper',
        `${rel(file)}: builds a response DTO (\`new …ResponseDto\` or \`as …ResponseDto\`). A response is built by the module's mapper (\`toResponse\` or a named method), injected where it is needed`,
      );
    }
    const inSlice = /\/(commands|queries)\/[^/]+\/[^/]+\.http\.controller\.ts$/.test(file);
    if (inSlice) {
      const name = source.match(CONTROLLER_CLASS)?.[1];
      if (name && !isNamedAfterSlice(name, basename(file, '.http.controller.ts'))) {
        fail(
          rel(file),
          'controller-not-named-after-slice',
          `${rel(file)}: its class is called ${name}. The generated client names the operation after the class, so it has the words of its slice: FindHostsHttpController in find-hosts`,
        );
      }
      for (const route of unboundedListRoutes(source)) {
        fail(
          rel(file),
          'list-route-unbounded',
          route.reason === null
            ? `${rel(file)}:${route.line}: a GET answers a bare array. Page it (PaginatedResponseDto: a limit and a page or cursor in, meta.total out), or name what keeps it small on a \`// Bounded: <why>\` line among its decorators (a cap enforced on write, a catalog, a vendor's page)`
            : `${rel(file)}:${route.line}: \`// Bounded: ${route.reason}\` names no reason; say what keeps the array small`,
        );
      }
    }
    // A probe is not a use case. `/health` and `/ready` report on the process,
    // have no command or query behind them and never will, so the contract
    // gives them a shape of their own rather than pretending they owe a slice.
    const isProbe = /\/probes\/[^/]+\.probe\.controller\.ts$/.test(file);
    if (HTTP_METHOD.test(source) && !inSlice && !isProbe) {
      fail(
        rel(file),
        'route-outside-slice',
        `${rel(file)}: declares an HTTP route outside a use-case controller. A route is the front door of one use case — put it in commands/<use-case>/ or queries/<use-case>/, or make it a probe under probes/`,
      );
    }
    if (inSlice && lineCount(file) > CONTROLLER_LINE_CAP) {
      fail(
        rel(file),
        'controller-over-cap',
        `${rel(file)}: ${lineCount(file)} lines; a controller dispatches and maps (cap ${CONTROLLER_LINE_CAP}). The work belongs in the handler`,
      );
    }
    if (
      /\/(commands|queries)\/[^/]+\/[^/]+\.(command-handler|query-handler)\.ts$/.test(file) &&
      lineCount(file) > HANDLER_LINE_CAP
    ) {
      fail(
        rel(file),
        'handler-over-cap',
        `${rel(file)}: ${lineCount(file)} lines; a handler orchestrates (cap ${HANDLER_LINE_CAP}). Push the rules into the domain and the I/O behind a port`,
      );
    }
  }
}

/**
 * Arithmetic on a raw epoch number mixes units and says nothing of what it
 * means, so a file that reads the clock that way is named in `CLOCK_READS`,
 * and even there the reading is not added to. What a listed file does with a
 * `now` it kept is a reviewer's to judge.
 */
function checkClock(dir, reads) {
  const unread = new Set(Object.keys(reads));
  for (const file of walk(dir)) {
    if (!file.endsWith('.ts') || /\/__tests__\/|\.spec\.ts$|\/migrations\//.test(file)) continue;
    const source = withoutComments(readFileSync(file, 'utf8'));
    if (!CLOCK_READS_ONE.test(source)) continue;
    const name = relative(dir, file);
    if (CLOCK_ARITHMETIC.test(source)) {
      fail(
        rel(file),
        'clock-arithmetic',
        `${rel(file)}: arithmetic on Date.now(). Use \`Time.now().add(Duration.…)\` or \`.since(…)\`, and performance.now() for time that passes inside the process`,
      );
    }
    if (!unread.delete(name) && !CLOCK_ARITHMETIC.test(source)) {
      fail(
        rel(file),
        'clock-read-unlisted',
        `${rel(file)}: reads Date.now(). Use \`Time.now()\`, or take \`now\` as an argument; a file that must have the number is named, with its reason, in CLOCK_READS in scripts/check-api-structure.mjs`,
      );
    }
  }
  for (const name of unread) {
    fail(
      `${rel(dir)}/${name}`,
      'stale-clock-read',
      `CLOCK_READS: ${name} no longer reads Date.now() — delete its entry in scripts/check-api-structure.mjs`,
    );
  }
}

/**
 * Check one source tree against the contract.
 *
 * Exported so the fixture suite can drive it over a tree it built, which is the
 * only way to assert on a violation the repository does not currently have.
 *
 * @param {string} dir the `src` directory to check
 * @param {{ root?: string, ledger?: Array<{path: string, kind: string}>, rootMappers?: string[], clockReads?: Record<string, string> }} [options]
 */
export function checkApiStructure(dir, options = {}) {
  const previous = [srcDir, reportRoot];
  srcDir = dir;
  reportRoot = options.root ?? root;
  errors = [];

  const modules = modulesIn(dir);
  const rootMappers = options.rootMappers ?? ROOT_MAPPERS;
  for (const name of modules) checkModule(name, rootMappers.includes(name));
  for (const name of rootMappers.filter((listed) => !modules.includes(listed))) {
    fail(
      name,
      'stale-root-mappers',
      `ROOT_MAPPERS: there is no module ${name} — delete its entry in scripts/check-api-structure.mjs`,
    );
  }
  checkClock(dir, options.clockReads ?? CLOCK_READS);

  // Subtract the ledger, and hold the ledger to being current: an entry that no
  // longer describes a real violation is debt that has been paid and not
  // written off, and the next person reads it as still owed.
  const key = ({ path, kind }) => `${path}\u0000${kind}`;
  const entries = options.ledger ?? LEDGER;
  const ledger = new Set(entries.map(key));
  const outstanding = errors.filter((error) => !ledger.delete(key(error)));
  for (const entry of entries) {
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      outstanding.push({
        path: entry.path,
        kind: 'ledger-entry-without-reason',
        message: `LEDGER: ${entry.path} ("${entry.kind}") carries no reason — say what it is waiting for, or fix the file`,
      });
    }
  }
  for (const stale of ledger) {
    const [path, kind] = stale.split('\u0000');
    outstanding.push({
      path,
      kind: 'stale-ledger-entry',
      message: `LEDGER: ${path} no longer reports "${kind}" — delete that entry from LEDGER in scripts/check-api-structure.mjs`,
    });
  }

  [srcDir, reportRoot] = previous;
  return { modules, outstanding, ledgered: entries.length };
}

// Run as a script; imported by the fixture suite without any of this firing.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (!existsSync(API_SRC)) {
    console.log('API structure: apps/api is not part of this project.');
    process.exit(0);
  }

  const { modules, outstanding, ledgered } = checkApiStructure(API_SRC);

  if (outstanding.length > 0) {
    console.error(
      `API structure: ${outstanding.length} problem${outstanding.length === 1 ? '' : 's'}\n`,
    );
    for (const error of outstanding) console.error(`  ✖ ${error.message}`);
    console.error('\nSee apps/api/ARCHITECTURE.md');
    process.exit(1);
  }
  console.log(
    `API structure: ${modules.length} modules conform` +
      (ledgered ? `, with ${ledgered} ledgered violations.` : '.'),
  );
}
