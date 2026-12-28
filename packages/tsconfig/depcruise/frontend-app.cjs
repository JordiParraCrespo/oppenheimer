/**
 * Dependency-cruiser rules for a frontend app (`apps/web`, `apps/mobile`). The
 * app's `.dependency-cruiser.cjs` calls this with its product and its route
 * directory; the rules are the frontend layout contract.
 *
 * The kind directories of a feature are import boundaries as much as folders:
 * `forms/` and `components/` render props and never fetch, `screens/`,
 * `sections/` and `dialogs/` are where a query lands, `hooks/` is where an
 * effect lives, `lib/` has no JSX. Routes compose; they never reach into a
 * feature's internals. Features never import each other — what two need moves
 * to the platform kit.
 */
const frontendPackagePath = require('./frontend-package-path.cjs');

const QUERY_PORT = [
  // the domain packages' React bindings
  frontendPackagePath('(core|consumer|admin)/((dist|src)/)?react'),
  'node_modules/@tanstack/react-query/',
];
const ROUTER = ['node_modules/@tanstack/react-router/', 'node_modules/expo-router/'];

/**
 * @param {object} options
 * @param {'consumer' | 'admin'} options.product the product package this app loads
 * @param {string} options.routes the route directory, `src/routes` or `app`
 * @param {string} options.features the feature directory, `src/features` or `features`
 * @param {'web' | 'mobile'} options.platform which kit the app builds on
 * @param {string} [options.providers] the app's provider directory, `src/providers` by default
 * @param {string} [options.lib] the directory of the app's own configuration, `src/lib` by default
 * @param {string[]} [options.libThatReads] files of a feature's `lib/` that `lib-stays-pure` lets be, as patterns
 */
module.exports = function frontendApp({
  product,
  routes,
  features,
  platform,
  providers = 'src/providers',
  lib = 'src/lib',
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
          'A route mounts a feature and a provider wraps it, so a feature imports neither, not even a type. It reads its route by the path (`getRouteApi`, as apps/web/src/features/tasks/hooks/use-board-filter.ts does); what it shares with them lives in its own lib/ or in the kit.',
        severity: 'error',
        from: { path: `^${features}/` },
        to: { path: [`^${routes}/`, `^${providers}/`] },
      },
      {
        name: 'app-lib-below-features',
        comment:
          'The app’s own lib/ holds its configuration, and every feature reads it. So it imports no feature, route or provider: through it one feature would reach another. What two features need belongs in the kit.',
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
          'lib/ holds types, mappers and constants: a function there is handed what it works on, as apps/web/src/features/sessions/lib/session-groups.ts is, and calls neither the query port nor the router. What reads is a hook in hooks/; a redirect is the route’s.',
        severity: 'error',
        from: {
          path: `^${features}/[^/]+/lib/`,
          ...(libThatReads.length > 0 ? { pathNot: libThatReads } : {}),
        },
        to: { path: [...QUERY_PORT, ...ROUTER], dependencyTypesNot: ['type-only'] },
      },
      {
        name: 'lib-has-no-jsx',
        comment:
          'features/*/lib/ holds types, mappers and constants. Rendering belongs in a component.',
        severity: 'error',
        from: { path: `^${features}/[^/]+/lib/` },
        to: { path: 'node_modules/react(-dom)?/', dependencyTypesNot: ['type-only'] },
      },
      {
        name: 'providers-mount-dialogs',
        comment:
          'providers/ is app glue around the routes: it may mount a feature’s dialogs (the console’s dialog owner lazy-loads them), and reach the kit, the kernel and the product package. A screen, section or hook it wants belongs to a route.',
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
        to: { path: ['node_modules/@tanstack/(react-query|query-core)/', '(^|/)api-client(/|$)'] },
      },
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
