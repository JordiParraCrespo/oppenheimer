/**
 * Architecture fitness rules for the Domain-Driven Hexagon layout (ARCHITECTURE.md).
 * Run with: pnpm --filter @oppenheimer/api arch
 *
 * These police the direction of dependencies; the shape of a module (which
 * directories exist, what a file may be called) is `scripts/check-api-structure.mjs`.
 *
 * A `pathNot` exception naming specific files is a ledger entry, not a carve-out: a
 * known violation waiting on a refactor, and the comment says which. Adding a name to
 * one of those lists needs the same scrutiny as deleting the rule.
 */

const { agentSdksLiveInAgents } = require('@oppenheimer/tsconfig/depcruise/backend-package.cjs');

/**
 * A spec asserts on the thing it tests, and some of them (the route-policy and
 * error-catalog sweeps) deliberately enumerate every controller in the app.
 * Tests are held to the structure contract, not to the dependency direction.
 */
const TESTS = ['\\.spec\\.ts$', '^src/[^/]+/__tests__/', '^src/__tests__/'];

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
  '\\.di-tokens\\.ts$', // the token a port is bound to
  '\\.repository\\.port\\.ts$', // the port itself
  '^src/[^/]+/infrastructure/[^/]+\\.port\\.ts$', // ports for non-database adapters
  '^src/[^/]+/application/[^/]+\\.port\\.ts$', // ports an application layer publishes
  '^src/[^/]+/domain/', // entities, value objects, events, errors
  '^src/[^/]+/dtos/', // the response contracts it publishes
  '\\.(command|query)\\.ts$', // a bus message, to dispatch it
  '^src/[^/]+/(guards|decorators|interceptors)/', // the inbound adapters it offers
  '\\.resource\\.ts$', // the CASL resource it owns
  '\\.orm-entity\\.ts$', // covered, more tightly, by orm-entity-stays-in-database
  '^src/[^/]+/[^/]+\\.module\\.ts$', // module wiring imports module wiring
  // The toolkit for writing a Better Auth adapter — request headers, the error
  // invoker, the envelope narrowing. A module that owns records Better Auth
  // keeps needs these to write its own gateway, so they are published. The
  // configured instance beside them is published too, but only to adapters:
  // `better-auth-stays-behind-an-adapter` below is what enforces that.
  '^src/auth/infrastructure/better-auth\\.util\\.ts$',
  '^src/auth/infrastructure/better-auth\\.config\\.ts$',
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
        'The domain layer may only depend on @oppenheimer/backend-ddd, @oppenheimer/backend-authz, @oppenheimer/shared and node core. No NestJS, TypeORM, oxide.ts, @oppenheimer/backend-core, or any other infrastructure.',
      severity: 'error',
      from: { path: '^src/[^/]+/domain/' },
      to: {
        dependencyTypesNot: ['core'],
        pathNot: ['^src/[^/]+/domain/', 'packages/(backend/ddd|backend/authz|shared)/'],
      },
    },
    {
      name: 'domain-loads-ddd-domain',
      comment:
        'A domain loads @oppenheimer/backend-ddd/domain, the pure building blocks. The package root re-exports ./persistence, which loads TypeORM, so a runtime import of the root or of ./persistence brings TypeORM into the domain; a type-only import loads nothing and is allowed. The ledger below is the cursor policies that call the keyset paging helpers (CursorCodec, keysetCursorOf, listCursorOf, isPrintedTimestamptz), which only ./persistence exports today; each leaves it once ./domain exports them.',
      severity: 'error',
      from: {
        path: '^src/[^/]+/domain/',
        pathNot: [
          '^src/bots-chat/domain/bot-list-cursor\\.policy\\.ts$',
          '^src/bots/domain/bot-revision-cursor\\.policy\\.ts$',
          '^src/bots/domain/person-fact-cursor\\.policy\\.ts$',
          '^src/inbox/domain/inbox-report-cursor\\.policy\\.ts$',
          '^src/mail/domain/scheduled-mail-cursor\\.policy\\.ts$',
          '^src/projects/domain/project-list-cursor\\.policy\\.ts$',
          '^src/sessions/domain/session-list-cursor\\.policy\\.ts$',
          '^src/tasks/domain/milestone-list-cursor\\.policy\\.ts$',
          '^src/tasks/domain/task-column-cursor\\.policy\\.ts$',
        ],
      },
      to: {
        path: 'packages/backend/ddd/(dist|src)/(index|persistence)(\\.d)?\\.(js|ts)$',
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'domain-no-outward-imports',
      comment:
        'The domain must not depend on its own outer layers. It is the centre: everything else may look in, it looks at nothing.',
      severity: 'error',
      from: { path: '^src/([^/]+)/domain/' },
      to: {
        path: '^src/$1/(database|infrastructure|commands|queries|application|dtos|guards|decorators|interceptors)/',
      },
    },
    {
      name: 'handlers-depend-on-port-not-adapter',
      comment:
        'Application and interface layers depend on the port, never on the concrete adapter (*.repository.ts, *.adapter.ts, *.gateway.ts). The adapter is chosen once, in the module.',
      severity: 'error',
      from: {
        path: '^src/[^/]+/(commands|queries|application)/',
        pathNot: TESTS,
      },
      to: {
        path: '\\.(repository|adapter|gateway)\\.ts$',
      },
    },
    {
      name: 'controllers-go-through-the-bus',
      comment:
        'An HTTP controller translates a request into a command or query and maps the result back. It does not reach for persistence — no repository, no port, no ORM model. If it needs data, it dispatches for it.',
      severity: 'error',
      from: { path: '\\.http\\.controller\\.ts$' },
      to: {
        path: '^src/[^/]+/database/',
        // A read model's shape may be named in a signature; what a controller
        // may not do is call persistence. Only runtime edges are the offence.
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'orm-entity-stays-in-database',
      comment:
        'TypeORM persistence models (*.orm-entity.ts) belong to the database layer. Outer layers use the domain entity instead. (The mapper and module wiring are exempt.)',
      severity: 'error',
      from: {
        path: '^src/[^/]+/(domain|commands|queries|application|dtos|guards|decorators|interceptors)/',
        pathNot: TESTS,
      },
      to: { path: '\\.orm-entity\\.ts$' },
    },
    {
      name: 'typeorm-stays-in-the-adapters',
      comment:
        'TypeORM is a detail of the persistence adapter. Everything inside it — including application-layer policies and resolvers — asks a repository port instead, so the store can change without them noticing.',
      severity: 'error',
      from: {
        path: '^src/[^/]+/(domain|commands|queries|application|dtos|guards|decorators|interceptors)/',
      },
      to: { path: 'node_modules/(typeorm|@nestjs/typeorm)/' },
    },
    {
      name: 'better-auth-stays-behind-an-adapter',
      comment:
        'Better Auth owns the identity tables and is an external system like any other: it is reached through src/auth/infrastructure/ or a module’s own gateway, never imported into a handler or a controller.',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: [
          '^src/[^/]+/infrastructure/',
          '^src/[^/]+/[^/]+\\.module\\.ts$',
          '^src/app\\.module\\.ts$', // the composition root wires the provider
          // A guard is an inbound adapter, and these are the auth module's
          // own: authenticating a request is the integration this module
          // exists for. No other module's guards are admitted here.
          '^src/auth/guards/',
          ...TESTS,
          // The seed is a composition root of its own: a standalone script
          // that signs its accounts up through Better Auth, as the app does.
          '^src/database/seed\\.ts$',
          // Ledger: profile's error mapper folds Better Auth's error codes onto
          // this module's catalog, which needs the invoker but is not itself an
          // adapter. It belongs beside the gateway once that file moves.
          '^src/profile/profile-error\\.mapper\\.ts$',
        ],
      },
      to: {
        path: [
          'node_modules/better-auth/',
          // The configured instance is the same dependency wearing a local
          // path. Without this the rule is vacuously true: nothing imports the
          // library directly, everything imports `auth` from here.
          '^src/auth/infrastructure/better-auth\\.config\\.ts$',
        ],
      },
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
      from: { path: '^src/([^/]+)/(commands|queries)/([^/]+)/' },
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
        path: '^src/([^/]+)/',
        pathNot: ['^src/[^/]+/[^/]+\\.module\\.ts$', ...TESTS],
      },
      to: { path: '^src/(?!$1/)[^/]+/[^/]+\\.module\\.ts$' },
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
      name: 'no-cross-module-internals',
      comment:
        'A module publishes its domain, its DTOs, its ports, its DI tokens, its bus messages and its inbound adapters. Its handlers, controllers, mappers and concrete adapters are its own. Reaching past that surface couples two modules at the seam that is meant to be replaceable.',
      severity: 'error',
      from: {
        path: '^src/([^/]+)/',
        pathNot: [
          ...TESTS,
          // The seed is a composition root of its own: a standalone script
          // with no command bus, so it builds the handlers sign-up would have
          // dispatched and owes itself their side effects.
          '^src/database/seed\\.ts$',
        ],
      },
      to: {
        path: '^src/(?!$1/)[^/]+/',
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
