const frontendPackagePath = require('./frontend-package-path.cjs');

/**
 * Dependency-cruiser rules for a platform kit (`packages/frontend/web`,
 * `/mobile`). A kit is organised by concern; which kind directories one may have
 * is `KITS` in `scripts/checks/frontend/structure/apps.mjs`. The concerns are layered,
 * and the layering is what keeps `shell` from becoming everything's dependency.
 *
 * @param {object} options
 * @param {string[]} options.leaves concerns that import the design system, the kernel and each other
 * @param {boolean} [options.leavesImportNoLeaf] true where a leaf may not import another leaf
 * @param {string[]} options.middle concerns that build on the leaves
 * @param {string[]} options.top concerns that may import anything below
 */
module.exports = function frontendKit({ leaves, leavesImportNoLeaf = false, middle, top }) {
  const group = (names) => `^src/(${names.join('|')})/`;
  return {
    forbidden: [
      {
        name: 'no-circular',
        severity: 'error',
        from: {},
        // A type-only edge cannot cause a runtime cycle; only value imports count.
        to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
      },
      {
        name: 'resolves',
        comment:
          'An import that resolves to nothing goes past the rules that know a file by its path. It is an app’s alias (`@/…`), a file that the package does not export, or one that is newer than its last build: `pnpm turbo run build --filter <package>`.',
        severity: 'error',
        from: {},
        to: { couldNotResolve: true },
      },
      {
        name: 'concern-has-a-layer',
        comment:
          'A concern is in one of `leaves`, `middle` and `top` of the kit’s .dependency-cruiser.cjs, or no rule says what it may import. Put this one in the lowest that its imports allow.',
        severity: 'error',
        from: {
          path: '^src/[^/]+/',
          pathNot: [group([...leaves, ...middle, ...top]), '\\.d\\.ts$'],
        },
        to: {},
      },
      {
        name: 'leaves-stay-leaves',
        comment: `${leaves.join(', ')} never import a concern above them.`,
        severity: 'error',
        from: { path: group(leaves) },
        to: { path: group([...middle, ...top]) },
      },
      ...(leavesImportNoLeaf
        ? [
            {
              name: 'leaves-import-no-leaf',
              comment: `${leaves.join(', ')} never import each other. A concern that builds on a leaf belongs in the middle.`,
              severity: 'error',
              from: { path: group(leaves) },
              to: { path: group(leaves), pathNot: '^src/$1/' },
            },
          ]
        : []),
      {
        name: 'middle-below-top',
        comment: `${middle.join(', ')} build on the leaves, never on ${top.join(', ')} and never on each other. What two of them need is a leaf.`,
        severity: 'error',
        from: { path: group(middle) },
        to: { path: [group(middle), group(top)], pathNot: '^src/$1/' },
      },
      {
        name: 'concerns-meet-at-their-index',
        comment:
          'A concern imports another concern through that concern’s index.ts, so the dependency is visible in one place and nothing internal leaks. The kit’s own src/index.ts is every concern at once: name the one you need (`../../i18n`).',
        severity: 'error',
        from: { path: '^src/([^/]+)/' },
        to: {
          path: ['^src/[^/]+/', '^src/index\\.ts$'],
          pathNot: ['^src/$1/', '^src/[^/]+/index\\.ts$'],
        },
      },
      {
        name: 'lib-has-no-jsx',
        comment: 'A concern’s lib/ holds helpers; rendering belongs in components/.',
        severity: 'error',
        from: { path: '^src/[^/]+/lib/' },
        to: { path: 'node_modules/react(-dom)?/', dependencyTypesNot: ['type-only'] },
      },
      {
        name: 'kit-knows-no-product',
        comment:
          'The kit sits below the apps of its platform and imports only the kernel, never a product package nor the API client. A component that needs a product hook belongs to an app, not to the kit.',
        severity: 'error',
        from: {},
        to: { path: [frontendPackagePath('consumer|admin'), '(^|/)api-client(/|$)'] },
      },
      {
        name: 'kit-knows-no-app',
        severity: 'error',
        from: {},
        to: { path: '^apps/|/apps/' },
      },
    ],
    options: {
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
