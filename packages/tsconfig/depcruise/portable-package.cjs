const TEST_CODE = '\\.(spec|test)\\.ts$|/__tests__/';

/**
 * Dependency-cruiser rules for a package that runs anywhere a standard
 * JavaScript runtime does (`packages/agents-sdk`): a browser, a worker, Node.
 * Its shipped code imports its own files and nothing else, so no server, app
 * or vendor library can arrive with it, in code or in a type. A Node global
 * (`process`, `Buffer`) is not an import: the package's `tsconfig.json` has no
 * Node types, so the build refuses one.
 */
module.exports = function portablePackage() {
  return {
    forbidden: [
      {
        name: 'no-circular',
        severity: 'error',
        from: {},
        to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
      },
      {
        name: 'resolves',
        comment:
          'An import that resolves to nothing: a file that is not there, or a package that this one may not have.',
        severity: 'error',
        from: {},
        to: { couldNotResolve: true },
      },
      {
        name: 'imports-only-itself',
        comment:
          'A portable package runs in a browser and in Node with nothing installed beside it: no npm or workspace package, no Node module, no file outside src/, not even for a type. What a host has comes in through a port.',
        severity: 'error',
        from: { path: '^src/', pathNot: TEST_CODE },
        to: { pathNot: '^src/' },
      },
      {
        name: 'no-test-code-at-runtime',
        comment:
          'Shipped code that reaches a spec or a __tests__ file, directly or through another file, breaks when the build leaves tests out.',
        severity: 'error',
        from: { path: '^src/', pathNot: TEST_CODE },
        to: { path: TEST_CODE, reachable: true },
      },
    ],
    options: {
      doNotFollow: { path: 'node_modules|^\\.\\./' },
      tsConfig: { fileName: 'tsconfig.json' },
      // 'specify' reports type-only imports too: a declaration must be as portable as the code.
      tsPreCompilationDeps: 'specify',
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['import', 'require', 'types', 'default'],
      },
    },
  };
};
