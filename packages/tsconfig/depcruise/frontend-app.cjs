/**
 * Dependency-cruiser rules for a frontend app (`apps/web`, `apps/mobile`). The
 * app's `.dependency-cruiser.cjs` calls this with its product and its route
 * directory; the rules are the frontend layout contract.
 *
 * An app keeps its modules one of two ways. One that passes `features`
 * (`apps/mobile`) holds `features/<module>/<kind>/`: the kind directories are
 * import boundaries as much as folders. `forms/` and `components/` render props
 * and never fetch, `screens/`, `sections/` and `dialogs/` are where a query
 * lands, `hooks/` is where an effect lives, `lib/` has no JSX. Routes compose;
 * they never reach into a feature's internals. Features never import each other:
 * what two need moves to the platform kit.
 *
 * One that passes `src` (`apps/web`) holds modules directly under it, in the
 * layout `frontend-modules.cjs` describes: a view's private pieces sit beside
 * it, so the boundary is the unit instead of the kind directory.
 */
const { join } = require('node:path');
const { modulesIn, nameOf, publicFilesOf, unitsIn } = require('./frontend-modules.cjs');
const frontendPackagePath = require('./frontend-package-path.cjs');

const QUERY_PORT = [
  // the domain packages' React bindings
  frontendPackagePath('(core|consumer|admin)/((dist|src)/)?react'),
  'node_modules/@tanstack/react-query/',
];
const ROUTER = ['node_modules/@tanstack/react-router/', 'node_modules/expo-router/'];
/** What only a product package calls: an app goes through its hooks. */
const DATA_LAYER = ['node_modules/@tanstack/(react-query|query-core)/', '(^|/)api-client(/|$)'];
const REACT = 'node_modules/react(-dom)?/';

/**
 * @param {object} options
 * @param {'consumer' | 'admin'} options.product the product package this app loads
 * @param {string} options.routes the route directory, `src/routes` or `app`
 * @param {string} [options.features] the directory that holds modules in kind directories
 * @param {'web' | 'mobile'} options.platform which kit the app builds on
 * @param {string} [options.providers] the app's provider directory, `src/providers` by default
 * @param {string} [options.lib] the directory of the app's own configuration, `src/lib` by default
 * @param {string} [options.src] the directory that holds modules in the unit layout
 * @param {Record<string, { exposes?: string[]; reads?: string[] }>} [options.units] what each unit declares
 * @param {string[]} [options.libThatReads] files of a module's `lib/` that `module-lib-stays-pure` lets be, as patterns
 */
module.exports = function frontendApp({
  product,
  routes,
  features,
  platform,
  providers = 'src/providers',
  lib = 'src/lib',
  src,
  units = {},
  libThatReads = [],
}) {
  const other = product === 'consumer' ? 'admin' : 'consumer';
  const kit = `packages/frontend/${platform}/src/`;
  const kitEntry =
    platform === 'web'
      ? `${kit}index\\.ts$`
      : `${kit}(index|[a-z0-9-]+/index|platform/lib/(polyfills|device-accounts))\\.ts$`;

  return {
    forbidden: [
      {
        name: 'no-circular',
        comment: 'Circular dependencies make the graph impossible to reason about.',
        severity: 'error',
        from: {},
        // A type-only edge (a route importing the app's `RouterContext` type)
        // cannot cause a runtime cycle; only value imports count.
        to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
      },
      ...(features ? featureRules({ features, routes, providers, lib }) : []),
      ...(src ? moduleRules({ src, units, routes, providers, lib, libThatReads }) : []),
      {
        name: 'one-product-per-app',
        comment: `This app is the ${product} product and never loads the ${other} package.`,
        severity: 'error',
        from: {},
        to: { path: frontendPackagePath(other) },
      },
      {
        name: 'kit-through-its-entry',
        comment:
          'The platform kit is imported by its package name, never by a path into its src/. What is not exported is not public.',
        severity: 'error',
        from: {},
        to: { path: kit, pathNot: kitEntry },
      },
    ],
    options: {
      // Workspace packages resolve to their real path, outside node_modules;
      // their own rules live in their own config, so stop at the boundary.
      doNotFollow: { path: 'node_modules|^../' },
      tsConfig: { fileName: 'tsconfig.json' },
      // 'specify' keeps type-only imports apart from value imports, so a lib/
      // file may name `ReactNode` without being told it renders.
      tsPreCompilationDeps: 'specify',
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['import', 'require', 'types', 'default'],
      },
      reporterOptions: { text: { highlightFocused: true } },
    },
  };
};

/** The rules for an app that keeps its modules in `features/<module>/<kind>/`. */
function featureRules({ features, routes, providers, lib }) {
  return [
    {
      name: 'features-are-islands',
      comment:
        'A feature never imports another feature. Something two features need belongs in the platform kit, promoted when the second consumer appears.',
      severity: 'error',
      from: { path: `^${features}/([^/]+)/` },
      to: { path: `^${features}/`, pathNot: `^${features}/$1/` },
    },
    {
      name: 'features-below-routes',
      comment:
        'A route mounts a feature and a provider wraps it, so a feature imports neither, not even a type. What the address says is a prop of its screen, as apps/mobile/app/(app)/tasks/[id].tsx hands over the id; what a feature shares with them lives in its own lib/ or in the kit.',
      severity: 'error',
      from: { path: `^${features}/` },
      to: { path: [`^${routes}/`, `^${providers}/`] },
    },
    {
      name: 'app-lib-below-features',
      comment:
        'The app’s own lib/ holds its configuration, and every feature may read it. So it imports no feature, route or provider: through it one feature would reach another. What two features need belongs in the kit.',
      severity: 'error',
      from: { path: `^${lib}/` },
      to: { path: [`^${features}/`, `^${routes}/`, `^${providers}/`] },
    },
    {
      name: 'routes-compose',
      comment:
        'A route file mounts a screen or composes sections and dialogs, and may read a feature’s lib/ for a search schema. It never reaches into forms, components or hooks.',
      severity: 'error',
      from: { path: `^${routes}/` },
      to: { path: `^${features}/[^/]+/(forms|components|hooks)/` },
    },
    {
      name: 'forms-and-components-stay-pure',
      comment:
        'forms/ and components/ take props and render. They never call the query port or the router, and import no section or screen, which do: a type that both need goes in lib/. The section, dialog or screen above them reads and passes the result down, or a section as `children`.',
      severity: 'error',
      from: { path: `^${features}/[^/]+/(forms|components)/` },
      to: { path: [...QUERY_PORT, ...ROUTER, `^${features}/[^/]+/(sections|screens)/`] },
    },
    {
      name: 'lib-stays-pure',
      comment:
        'lib/ holds types, mappers and constants: a function there is handed what it works on, as apps/mobile/features/sessions/lib/session-filters.ts is, and calls neither the query port nor the router. What reads is a hook in hooks/; a redirect is the route’s.',
      severity: 'error',
      from: { path: `^${features}/[^/]+/lib/` },
      to: { path: [...QUERY_PORT, ...ROUTER], dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'lib-has-no-jsx',
      comment:
        'features/*/lib/ holds types, mappers and constants. Rendering belongs in a component.',
      severity: 'error',
      from: { path: `^${features}/[^/]+/lib/` },
      to: { path: REACT, dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'providers-mount-dialogs',
      comment:
        'providers/ is app glue around the routes: it may mount a feature’s dialogs, and reach the kit, the kernel and the product package. A screen, section or hook it wants belongs to a route.',
      severity: 'error',
      from: { path: `^${providers}/` },
      to: { path: `^${features}/[^/]+/`, pathNot: `^${features}/[^/]+/dialogs/` },
    },
    {
      name: 'features-query-through-the-product',
      comment:
        'A feature reads and writes through the product package’s hooks, never through React Query or the API client itself: the repositories, the query keys, the cache updates and the entity sharing live there. Tests may reach them to build a client.',
      severity: 'error',
      from: { path: `^${features}/`, pathNot: `^${features}/[^/]+/__tests__/` },
      to: { path: DATA_LAYER },
    },
  ];
}

const anyOf = (names) => `(${names.join('|')})`;
const files = (names) => `${anyOf(names)}\\.tsx?$`;

/** The rules for modules directly under `src`; none while there are none. */
function moduleRules({ src, units, routes, providers, lib, libThatReads }) {
  const modules = modulesIn(src);
  if (modules.length === 0) return [];
  const module = `^${src}/${anyOf(modules)}/`;
  const tests = `${module}__tests__/`;
  /** What takes props and never reads: components/, forms/ and the files directly in tables/. */
  const pure = `${module}(components/|forms/|tables/[^/]+$)`;
  /** Every lib/ of a module: its own, and each unit's. */
  const libs = [`${module}lib/`, `${module}.+/lib/`];
  const all = modules.flatMap((name) =>
    unitsIn(join(src, name)).map((unit) => ({
      path: `${src}/${name}/${unit}`,
      declared: units[`${name}/${unit}`] ?? {},
    })),
  );

  return [
    {
      name: 'modules-are-islands',
      comment:
        'A module never imports another module. Something two of them need belongs in a package or the platform kit.',
      severity: 'error',
      from: { path: module },
      to: { path: module, pathNot: `^${src}/$1/` },
    },
    {
      name: 'modules-below-routes',
      comment:
        'A route mounts a module’s units and a provider wraps them, so a module imports neither, not even a type. It reads its route by the path (`getRouteApi`, as apps/web/src/tasks/screens/board/hooks/use-board-filter.ts does); what it shares with them lives in a lib/ of its own or in the kit. The spec of a route’s guard goes in apps/web/src/__tests__/.',
      severity: 'error',
      from: { path: module },
      to: { path: [`^${routes}/`, `^${providers}/`] },
    },
    {
      name: 'app-lib-below-modules',
      comment:
        'The app’s own lib/ holds its configuration, and every module may read it. So it imports no module, route or provider: through it one module would reach another. What two modules need belongs in the kit.',
      severity: 'error',
      from: { path: `^${lib}/` },
      to: { path: [module, `^${routes}/`, `^${providers}/`] },
    },
    {
      name: 'routes-mount-units',
      comment:
        'A route mounts a module’s screen or another of its units, and may read a search schema. Its components, forms, hooks and the parts its tables share are its own.',
      severity: 'error',
      from: { path: `^${routes}/` },
      to: { path: [pure, `${module}hooks/`, `${module}.+/hooks/`] },
    },
    {
      name: 'providers-mount-module-dialogs',
      comment: 'providers/ is app glue: of a module, it mounts only the dialogs.',
      severity: 'error',
      from: { path: `^${providers}/` },
      to: { path: module, pathNot: `${module}dialogs/` },
    },
    {
      name: 'module-components-stay-pure',
      comment:
        'A module’s components/ and forms/, and the parts its tables share, take props and render. They never call the query port or the router, and import no unit (a screen, a table, a dialog, a pane), which does: a type that both need goes in the module’s lib/. The unit that uses them reads and passes the result down, or another unit as `children`.',
      severity: 'error',
      from: { path: pure },
      to: {
        path: [...QUERY_PORT, ...ROUTER, module],
        pathNot: [pure, `${module}(hooks|lib)/`],
      },
    },
    {
      name: 'module-lib-stays-pure',
      comment:
        'A lib/, the module’s or a unit’s, holds types, mappers and constants: a function there is handed what it works on, as apps/web/src/sessions/lib/session-groups.ts is, and calls neither the query port nor the router. What reads is a hook in hooks/; a redirect is the route’s.',
      severity: 'error',
      from: { path: libs, pathNot: [tests, ...libThatReads] },
      to: { path: [...QUERY_PORT, ...ROUTER], dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'module-lib-has-no-jsx',
      comment:
        'A lib/ holds types, mappers and constants; React belongs in a component or a hook in hooks/.',
      severity: 'error',
      from: { path: libs, pathNot: tests },
      to: { path: REACT, dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'modules-query-through-the-product',
      comment:
        'A module reads and writes through the product package’s hooks, never through React Query or the API client itself: the repositories, the query keys, the cache updates and the entity sharing live there. Tests may reach them to build a client.',
      severity: 'error',
      from: { path: module, pathNot: tests },
      to: { path: DATA_LAYER },
    },
    ...all.flatMap(({ path, declared }) => [
      {
        name: `private-to-${nameOf(path)}`,
        comment: `Outside ${path}/, import only ${publicFilesOf(path, declared).join(', ')}. The rest is private to it; a file the unit means to share is declared in the app's units.cjs.`,
        severity: 'error',
        from: { path: `^${src}/`, pathNot: [`^${path}/`, tests] },
        to: { path: `^${path}/`, pathNot: `^${path}/${files(publicFilesOf(path, declared))}` },
      },
      {
        name: `reads-in-${nameOf(path)}`,
        comment: `In ${path}/, only the entry, the hooks in hooks/ and the components it declares under \`reads\` in the app's units.cjs read data or the router. The others take props.`,
        severity: 'error',
        from: {
          path: `^${path}/[^/]+$`,
          pathNot: `^${path}/${files([nameOf(path), ...(declared.reads ?? [])])}`,
        },
        to: { path: [...QUERY_PORT, ...ROUTER] },
      },
    ]),
  ];
}
