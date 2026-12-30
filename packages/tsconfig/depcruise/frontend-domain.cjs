const frontendPackagePath = require('./frontend-package-path.cjs');

/** The product packages that each role never imports. */
const OTHER_PRODUCTS = { core: 'consumer|admin', consumer: 'admin', admin: 'consumer' };

/**
 * Dependency-cruiser rules for a domain package (`packages/frontend/core`,
 * `/consumer`). The domain is platform-free and product-scoped: `modules/`
 * never knows React, the kernel never knows a product, and a product package
 * never knows another.
 *
 * @param {object} options
 * @param {'core' | 'consumer' | 'admin'} options.role
 */
module.exports = function frontendDomain({ role }) {
  return {
    forbidden: [
      {
        name: 'no-circular',
        severity: 'error',
        from: {},
        to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
      },
      {
        name: 'domain-knows-no-react',
        comment:
          'modules/ is entities, repositories and services. React lives in react/, which imports modules/ and never the other way round; the package’s own src/index.ts is both, so a module imports the file it needs, for a type too.',
        severity: 'error',
        from: { path: '^src/modules/' },
        to: {
          path: [
            '^src/react/',
            '^src/index\\.ts$',
            'node_modules/react/',
            'node_modules/@tanstack/react-query/',
          ],
        },
      },
      ...(role === 'core'
        ? []
        : [
            {
              name: 'kernel-without-react',
              comment:
                'modules/ and di/ import the kernel as `@oppenheimer/frontend-core/kernel`, as modules/hosts/hosts.repository.ts does, for a type too. The root is that entry with the React hooks, so a module that takes it no longer loads without React.',
              severity: 'error',
              from: { path: '^src/(modules|di)/' },
              to: {
                path: '^(\\.\\./core/(dist|src)/(index\\.|react/)|@oppenheimer/frontend-core(/react)?$)',
              },
            },
          ]),
      {
        name: 'one-api-client',
        comment:
          'The API client is imported by its package name: `heyApiSdk` and the DTO types, through `unwrap`. A path into its src/ reaches past the one generated client.',
        severity: 'error',
        from: {},
        to: {
          path: '(^|/)api-client/src/',
          pathNot: '(^|/)api-client/src/index\\.ts$',
        },
      },
      {
        name: 'repositories-call-the-api',
        comment:
          'The API is called from a repository in modules/, where an answer becomes an entity and an error gets its name. A hook in react/ asks the module’s service through the container, as react/hosts.queries.ts does, and names no type of the client either: it has the entity’s.',
        severity: 'error',
        from: { path: '^src/react/', pathNot: '\\.(spec|test)\\.tsx?$|/__tests__/' },
        to: { path: '(^|/)api-client(/|$)' },
      },
      {
        name: role === 'core' ? 'kernel-knows-no-product' : 'products-never-meet',
        comment:
          role === 'core'
            ? 'The kernel sits below every product and imports none. What a product builds on is a kernel contract (a query key, a persist option), not an import.'
            : 'A product package never imports another product package. Where products meet, the meeting point is a kernel contract.',
        severity: 'error',
        from: {},
        to: { path: frontendPackagePath(OTHER_PRODUCTS[role]) },
      },
      {
        name: 'domain-knows-no-platform',
        comment: 'Nothing here is platform code: no DOM, no router, no platform kit.',
        severity: 'error',
        from: {},
        to: {
          path: [
            frontendPackagePath('web|mobile'),
            'node_modules/(react-dom|@tanstack/react-router)/',
            'node_modules/(react-native|expo-[a-z-]+)/',
          ],
        },
      },
    ],
    options: {
      doNotFollow: { path: 'node_modules|^../' },
      tsConfig: { fileName: 'tsconfig.json' },
      // 'specify' keeps type-only imports apart from value imports, which
      // no-circular's `dependencyTypesNot: ['type-only']` depends on.
      tsPreCompilationDeps: 'specify',
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['import', 'require', 'types', 'default'],
      },
      reporterOptions: { text: { highlightFocused: true } },
    },
  };
};
