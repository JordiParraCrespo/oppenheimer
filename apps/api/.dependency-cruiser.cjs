/**
 * Architecture fitness rules for the Domain-Driven Hexagon layout (ARCHITECTURE.md).
 * Run with: pnpm --filter @oppenheimer/api arch
 *
 * These police the direction of dependencies; the shape of a module (which
 * directories exist, what a file may be called) is `scripts/check-api-structure.mjs`.
 *
 * A `pathNot` exception naming specific files is a ledger entry, not a carve-out: the
 * comment says why it is accepted, or which refactor a known violation waits on. Adding
 * a name to one of those lists needs the same scrutiny as deleting the rule.
 */

const { MODULE, OTHER_MODULE } = require('@oppenheimer/tsconfig/depcruise/api-modules.cjs');
const { agentSdksLiveInAgents } = require('@oppenheimer/tsconfig/depcruise/backend-package.cjs');

/**
 * A spec asserts on the thing it tests, and some of them (the route-policy and
 * error-catalog sweeps) deliberately enumerate every controller in the app.
 * Tests are held to the structure contract, not to the dependency direction.
 */
const TESTS = ['\\.spec\\.ts$', `^src/${MODULE}/__tests__/`, '^src/__tests__/'];

/** What speaks to a table or to another system, behind a port. */
const ADAPTERS = '\\.(repository|adapter|gateway)\\.ts$';

/** Node modules that read no file, open no connection and start no process. */
const NODE_WITHOUT_IO = '^(buffer|crypto|events|path|url|util)(/|$)';

/**
 * What one module may reach for in another. Anything else — a handler, a
 * controller, a concrete adapter, a mapper — is that module's own business.
 */
const CROSS_MODULE_PUBLIC_SURFACE = [
  '^src/config/', // not a module: the composition root's configuration
  // `roles` is @Global precisely so its AbilityFactory is the app's one
  // answer to "what may this principal do". Handlers that check grantability
  // ask it by design; it is published surface. The auth kernel is the one
  // caller that may not name it — it asks through its own `ABILITY` port,
  // which `roles` binds to the same factory (see `auth-is-a-kernel`).
  '^src/roles/application/ability\\.factory\\.ts$',
  // The one way to report a system role the database does not have: two of
  // the three paths that raise it live outside `roles`.
  '^src/roles/application/missing-system-role\\.factory\\.ts$',
  // What a bot's tool is made with, for the modules inside `bots-chat` alone:
  // `bot-tools-are-made-in-bots-chat` below is what enforces that.
  '^src/bots-chat/application/tools/bot-tool\\.factory\\.ts$',
  '\\.di-tokens\\.ts$', // the token a port is bound to
  '\\.repository\\.port\\.ts$', // the port itself
  `^src/${MODULE}/infrastructure/[^/]+\\.port\\.ts$`, // ports for non-database adapters
  `^src/${MODULE}/application/[^/]+\\.port\\.ts$`, // ports an application layer publishes
  `^src/${MODULE}/application/[^/]+/[^/]+\\.port\\.ts$`, // the same, in a capability folder
  `^src/${MODULE}/domain/`, // entities, value objects, events, errors
  `^src/${MODULE}/dtos/[^/]+\\.dto\\.ts$`, // the response contracts it publishes, and not the mapper that builds them
  '\\.(command|query)\\.ts$', // a bus message, to dispatch it
  `^src/${MODULE}/(guards|decorators|interceptors)/`, // the inbound adapters it offers
  '\\.resource\\.ts$', // the CASL resource it owns
  '\\.orm-entity\\.ts$', // covered, more tightly, by orm-entity-stays-in-database
  `^src/${MODULE}/[^/]+\\.module\\.ts$`, // module wiring imports module wiring
  // The toolkit for writing a Better Auth adapter — request headers, the error
  // invoker, the envelope narrowing. A module that owns records Better Auth
  // keeps needs these to write its own gateway, so they are published, and so
  // is the configured instance beside them. Both only to adapters: the two
  // rules on Better Auth below are what enforces that.
  '^src/auth/infrastructure/better-auth\\.util\\.ts$',
  '^src/auth/infrastructure/better-auth\\.config\\.ts$',
];

/** Files that another module may import, and that would hand on to it whatever they pass on themselves. */
const HANDED_TO_OTHERS = [
  '\\.(port|di-tokens|command|query|resource)\\.ts$',
  `^src/${MODULE}/dtos/`,
];

/** The request and the response of a route, by either of the names that have their types. */
const EXPRESS = 'node_modules/(@types/)?express(-serve-static-core)?/';

/** What may name Better Auth. */
const BETTER_AUTH_ADAPTERS = [
  `^src/${MODULE}/infrastructure/`,
  '^src/(app|auth/auth)\\.module\\.ts$', // what wires the provider
  // A guard is an inbound adapter, and these are the auth module's
  // own: authenticating a request is the integration this module
  // exists for. No other module's guards are admitted here.
  '^src/auth/guards/',
  ...TESTS,
  // The seed is a composition root of its own: a standalone script
  // that signs its accounts up through Better Auth, as the app does.
  '^src/database/seed\\.ts$',
];

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment: 'Circular dependencies make the graph impossible to reason about.',
      severity: 'error',
      from: { path: '^src/' },
      to: { circular: true },
    },
    {
      name: 'production-imports-no-tests',
      comment:
        'Production code imports no test code (TESTS: a spec, or a file under a module’s or src’s own __tests__/, where the spec helpers live), type-only and re-exports included. tsconfig.build.json leaves them out of the build, so such an import ships test code in the app or names a module the built app cannot find. A test may import whatever it likes.',
      severity: 'error',
      from: { path: '^src/', pathNot: TESTS },
      to: { path: TESTS },
    },
    {
      name: 'domain-stays-pure',
      comment:
        'The domain layer may only depend on @oppenheimer/backend-ddd, @oppenheimer/backend-authz, @oppenheimer/shared and what `domain-does-no-io` allows of node core. No NestJS, TypeORM, oxide.ts, @oppenheimer/backend-core, or any other infrastructure.',
      severity: 'error',
      from: { path: `^src/${MODULE}/domain/` },
      to: {
        dependencyTypesNot: ['core'],
        pathNot: [`^src/${MODULE}/domain/`, 'packages/(backend/ddd|backend/authz|shared)/'],
      },
    },
    {
      name: 'domain-loads-ddd-domain',
      comment:
        'A domain loads @oppenheimer/backend-ddd/domain, the pure building blocks, and ./paging. The package root re-exports ./persistence, which loads TypeORM, so a runtime import of the root or of ./persistence brings TypeORM into the domain; a type-only import loads nothing and is allowed. A cursor policy takes the cursor contract (CursorCodec, keysetCursorOf, listCursorOf, isPrintedTimestamptz) from ./paging, which loads nothing either.',
      severity: 'error',
      from: { path: `^src/${MODULE}/domain/` },
      to: {
        path: 'packages/backend/ddd/(dist|src)/(index|persistence)(\\.d)?\\.(js|ts)$',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'only-a-cursor-policy-pages',
      comment:
        'A list’s cursor is written and read in a *-cursor.policy.ts. No other file of a domain needs @oppenheimer/backend-ddd/paging: an entity or another policy knows nothing of pages.',
      severity: 'error',
      from: {
        path: `^src/${MODULE}/domain/`,
        pathNot: ['-cursor\\.policy\\.ts$', ...TESTS],
      },
      to: { path: 'packages/backend/ddd/(dist|src)/paging' },
    },
    {
      name: 'domain-does-no-io',
      comment:
        'A domain reads no file, opens no connection and starts no process: an adapter does, behind a port. So of node core it loads only what does none of that, such as crypto, path and util. When it needs another such module, add the module to this rule. A type loads nothing and is allowed.',
      severity: 'error',
      from: {
        path: `^src/${MODULE}/domain/`,
        pathNot: [
          ...TESTS,
          // Accepted: it takes `BlockList` and `isIP`, which judge an address and open
          // no connection. Node keeps them in `net`.
          '^src/bots-chat/domain/web/web-address\\.policy\\.ts$',
        ],
      },
      to: {
        dependencyTypes: ['core'],
        dependencyTypesNot: ['type-only'],
        pathNot: NODE_WITHOUT_IO,
      },
    },
    {
      name: 'domain-no-outward-imports',
      comment:
        'The domain must not depend on its own outer layers. It is the centre: everything else may look in, it looks at nothing.',
      severity: 'error',
      from: { path: `^src/(${MODULE})/domain/` },
      to: {
        path: '^src/$1/(database|infrastructure|commands|queries|application|dtos|guards|decorators|interceptors)/',
      },
    },
    {
      name: 'application-knows-no-interface',
      comment:
        'A policy, a resolver or a factory in application/ serves a job or a listener as well as a route, so it names no response DTO, guard, decorator or interceptor and nothing of Express. What one of those shares with it is declared in application/ or domain/, and imported from there. A handler may name a response DTO, since many answer with one: `use-cases-know-no-route` keeps the rest from it.',
      severity: 'error',
      from: {
        path: `^src/${MODULE}/application/`,
        pathNot: [
          ...TESTS,
          // Accepted: it answers the response DTO, for the controllers of `sessions`. A
          // response shows the reader’s mutes. They come from a port, and a mapper has none.
          '^src/sessions/application/session-response\\.factory\\.ts$',
        ],
      },
      to: { path: [`^src/${MODULE}/(dtos|guards|decorators|interceptors)/`, EXPRESS] },
    },
    {
      name: 'use-cases-are-the-outer-layer',
      comment:
        'What is in application/, database/ and infrastructure/ serves the use cases of its module, so it imports no handler, controller or request DTO of theirs. It may dispatch a message, and `import type` what a handler answers.',
      severity: 'error',
      from: { path: `^src/(${MODULE})/(application|database|infrastructure)/`, pathNot: TESTS },
      to: {
        path: '^src/$1/(commands|queries)/',
        pathNot: '\\.(command|query)\\.ts$',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'request-dto-stays-in-its-use-case',
      comment:
        'A request DTO is the shape of one route, and the controller of that route turns it into a message. So application/, database/, infrastructure/, dtos/ and a mapper name no request DTO and no controller, not even with `import type`. They declare for themselves what they take, as FindUsersParams in user.repository.port.ts.',
      severity: 'error',
      from: {
        path: `^src/(${MODULE})/((application|database|infrastructure|dtos)/|[^/]+\\.mapper\\.ts$)`,
        pathNot: TESTS,
      },
      to: {
        path: '^src/$1/(commands|queries)/',
        pathNot: '\\.(command|query)(-handler)?\\.ts$',
      },
    },
    {
      name: 'published-files-hand-out-no-error-class',
      comment:
        'A port, a token, a message, a resource and a DTO are what another module may import. An error class handed on through one lets that module raise or match an error of a catalog that is not its own: it tells it by its `code`, or raises the entry itself.',
      severity: 'error',
      from: { path: HANDED_TO_OTHERS },
      // The factories of the catalogs, and the three façades of Better Auth, which make theirs
      // beside the invoker.
      to: { path: '-(errors\\.factory|error\\.util)\\.ts$' },
    },
    {
      name: 'use-cases-know-no-route',
      comment:
        'A command, a query and their handler are asked by a job, a listener and a bot’s tool as well as by a route, so they name no request DTO, controller, guard, decorator or interceptor and nothing of Express, not even with `import type`. A message declares what it carries, with a type of domain/ or of @oppenheimer/shared.',
      severity: 'error',
      from: { path: '\\.(command|query)(-handler)?\\.ts$' },
      to: {
        path: [
          '\\.(request\\.dto|controller)\\.ts$',
          `^src/${MODULE}/(guards|decorators|interceptors)/`,
          EXPRESS,
        ],
      },
    },
    {
      name: 'handlers-depend-on-port-not-adapter',
      comment:
        'Application and interface layers depend on the port, never on the concrete adapter (*.repository.ts, *.adapter.ts, *.gateway.ts). The adapter is chosen once, in the module.',
      severity: 'error',
      from: {
        path: `^src/${MODULE}/(commands|queries|application)/`,
        pathNot: TESTS,
      },
      to: { path: ADAPTERS },
    },
    {
      name: 'published-files-hand-out-no-adapter',
      comment:
        'A port, a token, a message, a resource or a DTO that names a concrete adapter (*.repository.ts, *.adapter.ts, *.gateway.ts) hands it on, to a handler that then imports no adapter itself.',
      severity: 'error',
      from: { path: HANDED_TO_OTHERS },
      to: { path: ADAPTERS },
    },
    {
      name: 'guards-depend-on-port-not-adapter',
      comment:
        'A guard, a decorator or an interceptor asks a port, never the concrete adapter (*.repository.ts, *.adapter.ts, *.gateway.ts). The adapter is chosen once, in the module.',
      severity: 'error',
      from: { path: `^src/${MODULE}/(guards|decorators|interceptors)/`, pathNot: TESTS },
      to: { path: ADAPTERS },
    },
    {
      name: 'controllers-go-through-the-bus',
      comment:
        'A controller translates a request into a command or query and maps the result back. It does not reach for persistence — no repository, no port, no ORM model. If it needs data, it dispatches for it. A probe has no use case behind it, and its controller asks an indicator.',
      severity: 'error',
      from: { path: '\\.controller\\.ts$' },
      to: {
        path: `^src/${MODULE}/database/`,
        // A read model's shape may be named in a signature; what a controller
        // may not do is call persistence. Only runtime edges are the offence.
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'controllers-call-no-handler',
      comment:
        'A controller dispatches a message, and the bus finds the handler. One that calls a handler ties its route to how the use case is built. It may `import type` what a handler answers.',
      severity: 'error',
      from: { path: '\\.controller\\.ts$' },
      to: {
        path: '\\.(command|query)-handler\\.ts$',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'controllers-inject-no-port',
      comment:
        'A DI token is how a class is handed a port. A controller needs none: it dispatches, and the handler asks the port.',
      severity: 'error',
      from: {
        path: '\\.controller\\.ts$',
        pathNot: [
          // These four ask the avatar storage for the avatar’s link and hand it to the
          // mapper. They wait for `GetProfileQuery` to answer the link beside the account.
          '^src/profile/commands/delete-avatar/delete-avatar\\.http\\.controller\\.ts$',
          '^src/profile/commands/update-profile/update-profile\\.http\\.controller\\.ts$',
          '^src/profile/commands/upload-avatar/upload-avatar\\.http\\.controller\\.ts$',
          '^src/profile/queries/get-profile/get-profile\\.http\\.controller\\.ts$',
        ],
      },
      to: { path: '\\.di-tokens\\.ts$' },
    },
    {
      name: 'orm-entity-stays-in-database',
      comment:
        'TypeORM persistence models (*.orm-entity.ts) belong to the database layer. Outer layers use the domain entity instead, and a port hands out that entity, or a record that it declares itself. The mapper between the two is in database/. (Module wiring is exempt, and so is a mapper still at the root of its module.)',
      severity: 'error',
      from: {
        path: [
          `^src/${MODULE}/(domain|commands|queries|application|dtos|guards|decorators|interceptors)/`,
          `^src/${MODULE}/(database|infrastructure)/[^/]+\\.port\\.ts$`,
        ],
      },
      to: { path: '\\.orm-entity\\.ts$' },
    },
    {
      name: 'database-knows-no-response',
      comment:
        'What reads and writes rows hands out the domain entity, or a record that its port declares. So database/ names nothing of dtos/, not even with `import type`: the answer is built by dtos/*-response.mapper.ts, for the controller that sends it.',
      severity: 'error',
      from: { path: `^src/${MODULE}/database/`, pathNot: TESTS },
      to: { path: `^src/${MODULE}/dtos/` },
    },
    {
      name: 'typeorm-stays-in-the-adapters',
      comment:
        'TypeORM is a detail of the persistence adapter. Everything inside it — including application-layer policies and resolvers — asks a repository port instead, so the store can change without them noticing. A probe is left out: whether the database answers is what it asks.',
      severity: 'error',
      from: {
        path: [
          `^src/${MODULE}/(domain|commands|queries|application|dtos|guards|decorators|interceptors)/`,
          // What a module keeps at its root beside its wiring.
          `^src/${MODULE}/[^/]+\\.(mapper|di-tokens|resource)\\.ts$`,
          `^src/${MODULE}/(database|infrastructure)/[^/]+\\.mapper\\.ts$`,
        ],
      },
      to: { path: 'node_modules/(typeorm|@nestjs/typeorm)/' },
    },
    {
      name: 'only-adapters-do-io',
      comment:
        'A handler, a controller, a guard, a mapper and what is in application/ read no file, open no connection, start no process and load no vendor’s SDK. An adapter or a gateway in infrastructure/ does, and they ask its port: `hosts/infrastructure/dbip-geolocation.adapter.ts` reads its files behind `ip-geolocation.port.ts`. So from outside they load Nest, our own packages and what does none of that. When one needs another such package or node module, add it to this rule. A type loads nothing and is allowed.',
      severity: 'error',
      from: {
        path: [
          `^src/${MODULE}/(commands|queries|application|dtos|guards|decorators|interceptors)/`,
          `^src/${MODULE}/[^/]+\\.(mapper|di-tokens|resource)\\.ts$`,
          `^src/${MODULE}/(database|infrastructure)/[^/]+\\.mapper\\.ts$`,
        ],
        pathNot: [
          ...TESTS,
          // These three make an empty folder for one call of the bots’ engine and remove it.
          // They wait for B-21 in QUALITY-BACKLOG.md: with none given, the engine makes its own.
          '^src/bots-chat/application/turns/bot-completion\\.resolver\\.ts$',
          '^src/bots-chat/application/turns/bot-subagent-runner\\.factory\\.ts$',
          '^src/bots-chat/commands/run-bot-turn/run-bot-turn\\.command-handler\\.ts$',
        ],
      },
      to: {
        dependencyTypesNot: ['type-only'],
        pathNot: [
          '^src/',
          'packages/',
          NODE_WITHOUT_IO,
          '^stream(/|$)',
          // `multer` reads an upload into memory, for the interceptors.
          'node_modules/(@nestjs/[^/]+|multer|nestjs-zod|oxide\\.ts|rxjs|zod)/',
        ],
      },
    },
    {
      name: 'member-tables-have-one-writer',
      comment:
        'A session is one aggregate over several tables. WorkSessionRepository writes them all in the transaction it opens, and constructs the repositories of the member tables for that. Another class that uses one writes part of a session on its own.',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: ['^src/.+/work-session\\.repository\\.ts$', ...TESTS],
      },
      to: {
        path: '^src/.+/(session-checkout|session-cloud-run|session-turn|work-session-event)\\.repository\\.ts$',
      },
    },
    {
      name: 'better-auth-stays-behind-an-adapter',
      comment:
        'Better Auth owns the identity tables and is an external system like any other: it is reached through src/auth/infrastructure/ or a module’s own gateway, never imported into a handler or a controller.',
      severity: 'error',
      from: { path: '^src/', pathNot: BETTER_AUTH_ADAPTERS },
      to: {
        path: [
          'node_modules/(better-auth|@better-auth/[^/]+|@thallesp/nestjs-better-auth)/',
          'packages/auth/', // the configuration that the API shares with its clients
          // The configured instance is the same dependency wearing a local
          // path. Without this the rule is vacuously true: nothing imports the
          // library directly, everything imports `auth` from here.
          '^src/auth/infrastructure/better-auth\\.config\\.ts$',
        ],
      },
    },
    {
      name: 'bot-tools-are-made-in-bots-chat',
      comment:
        'bot-tool.factory.ts is how a bot’s tool is defined, bound and refused. The modules inside bots-chat define their tools with it and contribute them (BotsChatModule.contributeTools); any other module offers a port, and bots-chat makes the tool.',
      severity: 'error',
      from: { path: '^src/', pathNot: [...TESTS, '^src/bots-chat/'] },
      to: { path: '^src/bots-chat/application/tools/bot-tool\\.factory\\.ts$' },
    },
    {
      name: 'better-auth-toolkit-is-for-adapters',
      comment:
        'better-auth.util.ts holds what an adapter of Better Auth needs: the invoker, the request headers, the readers of what it answers. A handler or a resolver that reads such an answer knows the vendor behind the port.',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: [
          ...BETTER_AUTH_ADAPTERS,
          // Accepted: these two narrow what Better Auth answers, with the toolkit's readers. The
          // rule above refuses them the instance.
          '^src/(admin/admin-user|organizations/organization)\\.mapper\\.ts$',
        ],
      },
      to: { path: '^src/auth/infrastructure/better-auth\\.util\\.ts$' },
    },
    agentSdksLiveInAgents({ path: '^src/' }),
    {
      name: 'auth-is-a-kernel',
      comment:
        'src/auth is the kernel every other module is built on: it authenticates a request, resolves what its credential authorizes and applies the route’s policy. It must therefore know nothing of the features built on it — a credential kind is contributed with AuthModule.contributeCredentials, what a principal may do is asked through the ABILITY port, and who a credential belongs to through CREDENTIAL_OWNER. An import here is the kernel depending on one of its dependents, which is how the credential resolver came to hard-code API tokens.',
      severity: 'error',
      from: {
        path: '^src/auth/',
        pathNot: [
          ...TESTS,
          // The one accepted exception, and it is a dispatch, not a
          // dependency: this handler is where sign-up’s side effects are named,
          // and naming them means importing the command classes it puts on the
          // bus (roles’ default grant, organizations’ personal workspace). The
          // Better Auth hook that raises `CompleteSignUpCommand` can inject
          // nothing, which is why the orchestration is a handler here at all.
          '^src/auth/commands/complete-sign-up/complete-sign-up\\.command-handler\\.ts$',
        ],
      },
      to: {
        // `src/config` is not a module — it is the composition root’s
        // configuration, which every layer including this one may read.
        path: '^src/(?!auth/|config/)',
      },
    },
    {
      name: 'no-cross-slice-imports',
      comment:
        'Use-case slices are vertical and self-contained. Do not import another slice’s internals (handlers, controllers, request DTOs). Reusing another slice’s bus message (*.command.ts / *.query.ts) to dispatch is allowed.',
      severity: 'error',
      from: { path: `^src/(${MODULE})/(commands|queries)/([^/]+)/` },
      to: {
        path: '^src/$1/(commands|queries)/([^/]+)/',
        pathNot: ['^src/$1/(commands|queries)/$3/', '\\.(command|query)\\.ts$'],
      },
    },
    {
      name: 'only-wiring-imports-a-module',
      comment:
        'Only a *.module.ts imports another module’s *.module.ts. The class drags in everything that module binds, so a handler, a resolver or an adapter that needs something of it takes the port or the token it publishes.',
      severity: 'error',
      from: {
        path: `^src/(${MODULE})/`,
        pathNot: [`^src/${MODULE}/[^/]+\\.module\\.ts$`, ...TESTS],
      },
      to: { path: `^src/${OTHER_MODULE}/[^/]+\\.module\\.ts$` },
    },
    {
      name: 'no-module-imports-the-root',
      comment:
        'What is at the root of src/ starts the app: main.ts, app.module.ts and the API document. A module that imports from there reaches, through it, what another module keeps to itself.',
      severity: 'error',
      from: { path: '^src/[^/]+/', pathNot: TESTS },
      to: { path: '^src/[^/]+\\.ts$' },
    },
    {
      name: 'config-imports-no-module',
      comment:
        'src/config is read by every module and belongs to none, so it imports none. An import here ties two modules together where `module-graph.json`, which leaves src/config out, cannot see it.',
      severity: 'error',
      from: { path: '^src/config/', pathNot: TESTS },
      to: { path: '^src/(?!config/)[^/]+/' },
    },
    {
      name: 'reporter-starts-before-nest',
      comment:
        'instrument.ts starts the error reporter, which patches Nest, Express and the drivers as they load. Load one first, as a config made with `registerAs` does, and the traces lose their spans while everything else works. What the two share is a plain function, as `errorReportingConfig` is. An `import type` on the way counts too: a rule about what is reachable cannot tell it apart.',
      severity: 'error',
      from: { path: '^src/config/instrument\\.ts$' },
      to: {
        path: 'node_modules/(@nestjs|express|pg|ioredis|bullmq|typeorm)/',
        reachable: true,
      },
    },
    {
      name: 'no-cross-module-internals',
      comment:
        'A module publishes its domain, its DTOs, its ports, its DI tokens, its bus messages, its inbound adapters, its resources and its ORM entities. Its handlers, controllers, mappers and concrete adapters are its own. Reaching past that surface couples two modules at the seam that is meant to be replaceable.',
      severity: 'error',
      from: {
        path: `^src/(${MODULE})/`,
        pathNot: [
          ...TESTS,
          // The seed is a composition root of its own: a standalone script
          // with no command bus, so it builds the handlers sign-up would have
          // dispatched and owes itself their side effects.
          '^src/database/seed\\.ts$',
        ],
      },
      to: {
        path: `^src/${OTHER_MODULE}/`,
        pathNot: CROSS_MODULE_PUBLIC_SURFACE,
      },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'types', 'default'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
