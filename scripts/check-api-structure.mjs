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
 *  - a module's root carries its wiring and nothing else: the module, its
 *    mappers, its DI tokens, its CASL resource
 *  - every other file lives in one of the layer directories below, and its
 *    name says which layer it is in
 *  - a use case is a directory under commands/ or queries/, and every file in
 *    it is named after it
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
 *  - production code imports no spec and nothing under __tests__/
 *
 * Run: pnpm check:api-structure
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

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

/**
 * Directories under `apps/api/src` that are not modules: configuration, the
 * seed, the schema history, and the test suites that span modules.
 */
const NON_MODULES = new Set(['config', 'database', '__tests__']);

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
 * contract is concerned.
 */
const LAYERS = {
  domain: {
    what: 'the pure domain: aggregates, value objects, domain events, errors, and the rules and types that need nothing but them',
    files: [/\.entity\.ts$/, /\.errors\.ts$/, /\.policy\.ts$/, /\.factory\.ts$/, /\.types\.ts$/],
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
    what: 'persistence: the ORM model, the repository port and its TypeORM adapter',
    files: [/\.orm-entity\.ts$/, /\.repository\.port\.ts$/, /\.repository\.ts$/],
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
    what: 'outbound adapters for everything that is not the database: the port, its adapter, and the wiring that external system needs',
    files: [
      /\.port\.ts$/,
      /\.adapter\.ts$/,
      /\.gateway\.ts$/,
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
    dirs: {
      'event-handlers': {
        what: 'what reacts to a domain event after it is committed',
        files: [/\.domain-event-handler\.ts$/],
      },
      __tests__: { files: [/\.spec\.ts$/] },
    },
  },
  dtos: {
    what: 'the response contracts this module publishes',
    files: [/\.response\.dto\.ts$/],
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
  { pattern: /\.mapper\.ts$/, what: 'a mapper between domain, persistence and response' },
  { pattern: /\.di-tokens\.ts$/, what: 'the injection tokens the ports are bound to' },
  { pattern: /\.resource\.ts$/, what: 'the CASL resource this module owns' },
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

/** Where the unbounded list routes the check found when it landed wait to be paged. */
const LIST_DEBT = '; waiting to be paged (JordiParraCrespo/oppenheimer#1383)';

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
  {
    path: 'apps/api/src/pull-requests/pull-request.mapper.ts',
    kind: 'mapper-over-cap',
    reason:
      'GitHub reads to the queue, the detail, files, comments, activity and analytics, with the review-requested and stale rules inline; those rules belong in a domain policy',
  },
  {
    path: 'apps/api/src/hosts/host.mapper.ts',
    kind: 'mapper-over-cap',
    reason:
      'the host, its inventory, vitals, network and timeline, plus the timeline cursor codec and capability probing; the cursor and the probes are not mapping',
  },
  {
    path: 'apps/api/src/hosts/host.mapper.ts',
    kind: 'mapper-imports-domain-event',
    reason:
      '`toTimelineEntries` reads the events the aggregate raised in this request (`instanceof`) to answer the timeline without a re-read; it belongs on the entity, which knows its own events',
  },
  {
    path: 'apps/api/src/automations/automation.mapper.ts',
    kind: 'mapper-over-cap',
    reason:
      'the automation, its revision, targets and triggers, the trigger subjects index and the workspace limits; the subjects and limits are rules, not mapping',
  },
  {
    path: 'apps/api/src/bots-chat/bot-github-tool.mapper.ts',
    kind: 'mapper-over-cap',
    reason:
      'a bag of describe* functions that render GitHub reads as the bot reads them, with the limits beside them; a renderer, not a mapper, and wants a name and a layer of its own',
  },
  {
    path: 'apps/api/src/bots-chat/bot-message.mapper.ts',
    kind: 'mapper-over-cap',
    reason:
      'the message and the jsonb shapes it carries (mail drafts, subagent runs, images), each narrowed from unknown; the jsonb readers can move beside the entity',
  },
  {
    path: 'apps/api/src/automations/automation-run.mapper.ts',
    kind: 'mapper-over-cap',
    reason:
      'the run, its read model and the session launch it asks for; the launch command and the cause summary are decisions, not mapping',
  },
  {
    path: 'apps/api/src/bots-chat/bot-session-tool.mapper.ts',
    kind: 'mapper-over-cap',
    reason:
      "plans a session from the bot's input and words the session for the bot; `planSession` and the decision answers are rules that want a policy",
  },
  {
    path: 'apps/api/src/bots-chat/queries/find-bot-goal/find-bot-goal.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason:
      "an envelope (`{ goal }`) around the mapper's result; wants a mapper method that answers the envelope",
  },
  {
    path: 'apps/api/src/bots-chat/queries/find-bot-loop/find-bot-loop.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason:
      "an envelope around the mapper's result; wants a mapper method that answers the envelope",
  },
  {
    path: 'apps/api/src/bots-chat/queries/find-bot-suggestion/find-bot-suggestion.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason:
      "an envelope around the mapper's result; wants a mapper method that answers the envelope",
  },
  {
    path: 'apps/api/src/bots-chat/queries/find-pending-bot-question/find-pending-bot-question.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason:
      "an envelope around the mapper's result; wants a mapper method that answers the envelope",
  },
  {
    path: 'apps/api/src/github/commands/add-github-token/add-github-token.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason:
      "casts the handler's token read to the response DTO; the github module has no token mapper yet",
  },
  {
    path: 'apps/api/src/github/commands/check-github-token/check-github-token.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason:
      "casts the handler's token read to the response DTO; the github module has no token mapper yet",
  },
  {
    path: 'apps/api/src/github/commands/rename-github-token/rename-github-token.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason:
      "casts the handler's token read to the response DTO; the github module has no token mapper yet",
  },
  {
    path: 'apps/api/src/telegram/commands/open-telegram-owner-link/open-telegram-owner-link.http.controller.ts',
    kind: 'response-dto-outside-mapper',
    reason: 'builds the owner-link answer in the controller; wants a telegram mapper method',
  },
];
const tsFiles = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile());
const subDirs = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
const lineCount = (path) => readFileSync(path, 'utf8').split('\n').length;
const rel = (path) => relative(reportRoot, path);

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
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

function checkLayer(dir, label, spec) {
  checkFiles(dir, label, spec.files, spec.what);
  for (const sub of subDirs(dir)) {
    const subSpec = spec.dirs[sub.name];
    const subLabel = `${label}/${sub.name}`;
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

/**
 * Test code: a spec, a spec's helper (`*.spec-support.ts`, which the contract
 * admits only under `__tests__/`), or anything under a `__tests__/` directory.
 */
const isTestPath = (path) =>
  path.split('/').includes('__tests__') ||
  /\.spec(?:-support)?$/.test(path.replace(/\.(?:d\.ts|[cm]?[jt]s)$/, ''));

/**
 * Every module specifier `source` names, with its line: imports and re-exports
 * (`import type` and `export type` included), `import x = require()`, dynamic
 * `import()`, `require()` and `typeof import()`. Read from the syntax tree, so
 * a path in a comment or a plain string is not an import.
 */
function moduleSpecifiers(file, source) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  const add = (node) => {
    if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
      found.push({
        specifier: node.text,
        line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      });
    }
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isExternalModuleReference(node)) add(node.expression);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      add(node.argument.literal);
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

/**
 * Where `specifier`, imported from `file`, lands under `src`, as a path
 * relative to it: a relative path, the tsconfig's `@/*` alias, or a `src/…`
 * path through its `baseUrl`. A package is not the API's, and answers null.
 */
function resolveInSrc(file, specifier) {
  const fromSrc = (path) => relative(srcDir, path).split(sep).join('/');
  if (
    specifier.startsWith('./') ||
    specifier.startsWith('../') ||
    specifier === '.' ||
    specifier === '..'
  ) {
    return fromSrc(join(dirname(file), specifier));
  }
  if (specifier.startsWith('@/')) return posix.normalize(specifier.slice(2));
  if (specifier.startsWith('src/')) return posix.normalize(specifier.slice(4));
  return null;
}

/**
 * Production code imports no test code. The build leaves specs and
 * `__tests__/` out, so an import of one is test code shipped in the app, or a
 * module the built app cannot find. Every file under `src` is held to it, the
 * ones outside a module (`main.ts`, `config/`, `database/`) included; a test
 * may import whatever it likes.
 */
function checkProductionImports() {
  for (const file of walk(srcDir)) {
    if (!file.endsWith('.ts') || isTestPath(relative(srcDir, file).split(sep).join('/'))) continue;
    for (const { specifier, line } of moduleSpecifiers(file, readFileSync(file, 'utf8'))) {
      const target = resolveInSrc(file, specifier);
      if (target === null || !isTestPath(target)) continue;
      fail(
        rel(file),
        'production-imports-test',
        `${rel(file)}:${line}: imports test code ('${specifier}'). Specs and __tests__/ are left out of the build; move what production needs out of the test, into the layer that owns it`,
      );
    }
  }
}

function checkModule(name) {
  const moduleDir = join(srcDir, name);
  const label = `${relative(reportRoot, srcDir)}/${name}`;

  // Root: the module's wiring, and nothing that belongs to a layer.
  const rootFiles = tsFiles(moduleDir).map((e) => e.name);
  const moduleFiles = rootFiles.filter((f) => f.endsWith('.module.ts'));
  if (moduleFiles.length === 0) {
    fail(
      label,
      'no-module-file',
      `${label}: no *.module.ts — a directory under src/ is a module or it is not a directory`,
    );
  } else if (moduleFiles.length > 1) {
    fail(
      label,
      'multiple-module-files',
      `${label}: ${moduleFiles.join(', ')} — one module per directory; split it or merge them`,
    );
  }
  for (const file of rootFiles) {
    if (file.endsWith('.mapper.ts')) checkMapper(join(moduleDir, file));
    if (ROOT_FILES.some(({ pattern }) => pattern.test(file))) continue;
    if (file.endsWith('.mappers.ts')) {
      fail(
        `${label}/${file}`,
        'plural-mappers-file',
        `${label}/${file}: one mapper per aggregate, named for it — ${file.replace(/\.mappers\.ts$/, '.mapper.ts')}, not a bag of functions`,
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
        `${subLabel}: not a layer. A module holds ${Object.keys(LAYERS).join(', ')}`,
      );
      continue;
    }
    if (!requireNonEmpty(join(moduleDir, sub.name), subLabel)) continue;
    if (spec.slices) checkSlices(join(moduleDir, sub.name), subLabel, spec.slices);
    else checkLayer(join(moduleDir, sub.name), subLabel, spec);
  }

  // Routes, and the caps that keep a controller a controller.
  for (const file of walk(moduleDir)) {
    if (!file.endsWith('.ts')) continue;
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
 * Check one source tree against the contract.
 *
 * Exported so the fixture suite can drive it over a tree it built, which is the
 * only way to assert on a violation the repository does not currently have.
 *
 * @param {string} dir the `src` directory to check
 * @param {{ root?: string, ledger?: Array<{path: string, kind: string}> }} [options]
 */
export function checkApiStructure(dir, options = {}) {
  const previous = [srcDir, reportRoot];
  srcDir = dir;
  reportRoot = options.root ?? root;
  errors = [];

  const modules = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !NON_MODULES.has(e.name))
    .map((e) => e.name)
    .sort();
  for (const name of modules) checkModule(name);
  checkProductionImports();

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
