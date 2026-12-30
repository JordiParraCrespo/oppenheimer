/** What a module of the API may hold, as data: the rules beside this file read it. */

/** The mapper of a layer that sends no answer. Its name says so: an answer's is in dtos/. */
const OWN_MAPPER = /(?<!-response)\.mapper\.ts$/;

/**
 * The layer directories of a module, each with the names its files may have and
 * the directories it may nest. A directory with no entry here does not exist as
 * far as the contract is concerned (but `modules/`, which holds modules). A
 * `grouped` layer may also sort its files into folders named for a capability,
 * one level deep, each holding what the layer itself may hold.
 */
export const LAYERS = {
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
    files: [/\.orm-entity\.ts$/, /\.repository\.port\.ts$/, /\.repository\.ts$/, OWN_MAPPER],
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
      OWN_MAPPER,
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

/** What the root of a module holds: its wiring. */
export const ROOT_FILES = [
  // The NestJS module.
  '.module.ts',
  // The injection tokens the ports are bound to.
  '.di-tokens.ts',
  // The CASL resource this module owns.
  '.resource.ts',
];

/**
 * Directory names that used to mean "somewhere to put this", each with the
 * question the contract asks instead.
 */
export const DISSOLVED_DIRS = {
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

/** How a use case is named, and a capability that a layer's files are sorted under. */
export const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The front door of one use case, in the folder of its slice. */
export const SLICE_CONTROLLER = /\/(commands|queries)\/[^/]+\/[^/]+\.http\.controller\.ts$/;
