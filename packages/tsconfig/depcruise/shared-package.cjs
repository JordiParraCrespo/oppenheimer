const TEST_CODE = '\\.(spec|test)\\.ts$|/__tests__/';

/**
 * Dependency-cruiser rules for `packages/shared`, where every app starts
 * reading, the console and the phone included. What `AGENTS.md`, "Layout",
 * says a folder there does without is a rule here.
 */
module.exports = function sharedPackage() {
  return {
    forbidden: [
      {
        name: 'no-circular',
        comment:
          'Type-only imports included: the shared package is where every app starts reading, and a cycle has no first file. Move what both need to a file that imports neither (agents/definition.ts).',
        severity: 'error',
        from: {},
        to: { circular: true },
      },
      {
        name: 'declares-what-it-imports',
        comment:
          "An import of a package that this one's package.json does not list resolves all the same, to what another one installed: `react` is in the repository and has no place in what the API, `opp` and the MCP server load.",
        severity: 'error',
        from: {},
        to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown'] },
      },
      {
        name: 'time-has-no-dependency',
        comment:
          'time/ imports no package, no Node module and no other folder, so a browser, the API and a script read one clock. What parses or formats a time with a library goes beside its caller; time/duration.ts does its own arithmetic.',
        severity: 'error',
        from: { path: '^src/time/', pathNot: TEST_CODE },
        to: { pathNot: '^src/time/' },
      },
      {
        name: 'sessions-have-no-schema',
        comment:
          'sessions/ is what a client drives a session with, and loads no schema: take the type with `import type`, as session-launch.ts does, and put what parses in schemas/. A file of protocol/ that loads no Zod may be named in `pathNot` here.',
        severity: 'error',
        from: { path: '^src/sessions/', pathNot: TEST_CODE },
        to: {
          path: [
            'node_modules/zod/',
            '^src/(schemas|protocol)/',
            '^src/feature-flags/(index|schema)\\.ts$',
          ],
          pathNot: ['^src/protocol/folder-names\\.ts$'],
          dependencyTypesNot: ['type-only'],
        },
      },
      {
        name: 'catalogs-stay-off-the-root',
        comment:
          "The root barrel is what every client loads, so it passes on nothing of these folders, a type included. Import it by the folder's own subpath (`@oppenheimer/shared/agents`), which `./*` in `exports` already gives, and add no line to src/index.ts.",
        severity: 'error',
        from: { path: '^src/index\\.ts$' },
        to: { path: '^src/(agents|automations|decimal|feature-flags|protocol)/' },
      },
    ],
    options: {
      doNotFollow: { path: 'node_modules|^\\.\\./' },
      tsConfig: { fileName: 'tsconfig.json' },
      // A cycle of types counts here, so type-only imports are read like the others.
      tsPreCompilationDeps: true,
    },
  };
};
