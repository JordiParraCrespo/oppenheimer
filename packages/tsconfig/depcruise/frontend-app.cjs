/**
 * Dependency-cruiser rules for a frontend app (`apps/web`). The app's
 * `.dependency-cruiser.cjs` calls this with its product and its route
 * directory; the rules are the frontend layout contract.
 *
 * The kind directories of a feature are import boundaries as much as folders:
 * `forms/` and `components/` render props and never fetch, `screens/`,
 * `sections/` and `dialogs/` are where a query lands, `hooks/` is where an
 * effect lives, `lib/` has no JSX. Routes compose; they never reach into a
 * feature's internals. Features never import each other — what two need moves
 * to the platform kit.
 *
 * An app that passes `src` may also hold modules directly under it, in the
 * layout `frontend-modules.cjs` describes: there a view's private pieces sit
 * beside it, so the boundary is the unit instead of the kind directory.
 */
const { join } = require('node:path');
const { modulesIn, nameOf, publicFilesOf, unitsIn } = require('./frontend-modules.cjs');

const QUERY_PORT = [
  // the domain packages' React bindings, resolved through the workspace link
  'packages/frontend/(core|consumer|admin)/(dist|src)/react/',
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
 * @param {string} [options.src] the directory that holds modules in the unit layout
 * @param {Record<string, { exposes?: string[]; reads?: string[] }>} [options.units] what each unit declares
 */
module.exports = function frontendApp({
  product,
  routes,
  features,
  platform,
  providers = 'src/providers',
  src,
  units = {},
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
          'forms/ and components/ take props and render. They never call the query port or the router; the section, dialog or screen above them does and passes the result down.',
        severity: 'error',
        from: { path: `^${features}/[^/]+/(forms|components)/` },
        to: { path: [...QUERY_PORT, ...ROUTER] },
      },
      {
        name: 'lib-has-no-jsx',
        comment:
          'features/*/lib/ holds types, mappers and constants. Rendering belongs in a component.',
        severity: 'error',
        from: { path: `^${features}/[^/]+/lib/` },
        to: { path: 'node_modules/react/', dependencyTypesNot: ['type-only'] },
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
          'A feature reads and writes through the product package’s hooks, never React Query directly: the query keys, the cache updates and the entity sharing live there. Tests may reach it to build a client.',
        severity: 'error',
        from: { path: `^${features}/`, pathNot: `^${features}/[^/]+/__tests__/` },
        to: { path: 'node_modules/@tanstack/(react-query|query-core)/' },
      },
      {
        name: 'one-product-per-app',
        comment: `This app is the ${product} product and never loads the ${other} package.`,
        severity: 'error',
        from: {},
        to: { path: `packages/frontend/${other}/` },
      },
      {
        name: 'kit-through-its-entry',
        comment:
          'The platform kit is imported by its package name, never by a path into its src/. What is not exported is not public.',
        severity: 'error',
        from: {},
        to: { path: kit, pathNot: kitEntry },
      },
      ...(src ? moduleRules({ src, units, routes, features, providers }) : []),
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

const anyOf = (names) => `(${names.join('|')})`;
const files = (names) => `${anyOf(names)}\\.tsx?$`;

/** The rules for modules directly under `src`; none while there are none. */
function moduleRules({ src, units, routes, features, providers }) {
  const modules = modulesIn(src);
  if (modules.length === 0) return [];
  const module = `^${src}/${anyOf(modules)}/`;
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
        'A module never imports another module or a feature. Something two of them need belongs in a package or the platform kit.',
      severity: 'error',
      from: { path: module },
      to: { path: [module, `^${features}/`], pathNot: `^${src}/$1/` },
    },
    {
      name: 'features-do-not-import-modules',
      comment: 'A feature never imports a module, whichever layout each is in.',
      severity: 'error',
      from: { path: `^${features}/` },
      to: { path: module },
    },
    {
      name: 'routes-mount-units',
      comment:
        'A route mounts a module’s screen or another of its units, and may read a search schema. Its components, forms, hooks and the parts its tables share are its own.',
      severity: 'error',
      from: { path: `^${routes}/` },
      to: {
        path: [
          `${module}(components|forms|hooks)/`,
          `${module}tables/[^/]+$`,
          `${module}.+/use-[^/]+$`,
        ],
      },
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
        'A module’s components/ and forms/, and the parts its tables share, take props and render. The unit that uses them reads the data and the router.',
      severity: 'error',
      from: { path: [`${module}(components|forms)/`, `${module}tables/[^/]+$`] },
      to: { path: [...QUERY_PORT, ...ROUTER] },
    },
    {
      name: 'module-lib-has-no-jsx',
      comment:
        'A plain .ts file holds types, mappers and constants; React belongs in a component or a use-* hook.',
      severity: 'error',
      from: {
        path: [`${module}lib/`, `${module}.+\\.ts$`],
        pathNot: [`${module}.+/use-[^/]+$`, `${module}__tests__/`],
      },
      to: { path: 'node_modules/react/', dependencyTypesNot: ['type-only'] },
    },
    {
      name: 'modules-query-through-the-product',
      comment:
        'A module reads and writes through the product package’s hooks, never React Query directly. Tests may reach it to build a client.',
      severity: 'error',
      from: { path: module, pathNot: `${module}__tests__/` },
      to: { path: 'node_modules/@tanstack/(react-query|query-core)/' },
    },
    ...all.flatMap(({ path, declared }) => [
      {
        name: `private-to-${nameOf(path)}`,
        comment: `Outside ${path}/, import only ${publicFilesOf(path, declared).join(', ')}. The rest is private to it; a file the unit means to share is declared in the app's units.cjs.`,
        severity: 'error',
        from: { path: `^${src}/`, pathNot: [`^${path}/`, `${module}__tests__/`] },
        to: { path: `^${path}/`, pathNot: `^${path}/${files(publicFilesOf(path, declared))}` },
      },
      {
        name: `reads-in-${nameOf(path)}`,
        comment: `In ${path}/, only the entry, a use-* hook and the components it declares under \`reads\` in the app's units.cjs read data or the router. The others take props.`,
        severity: 'error',
        from: {
          path: `^${path}/[^/]+$`,
          pathNot: `^${path}/(${files([nameOf(path), ...(declared.reads ?? [])])}|use-)`,
        },
        to: { path: [...QUERY_PORT, ...ROUTER] },
      },
    ]),
  ];
}
