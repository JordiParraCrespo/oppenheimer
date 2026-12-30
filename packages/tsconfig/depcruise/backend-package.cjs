/**
 * Only @oppenheimer/backend-agents imports an agent SDK (the Claude Agent SDK,
 * Anthropic's, OpenAI's); everything else asks that package. The one list of
 * those SDKs, used here and by the API's own rules.
 *
 * @param {object} [from] the files the rule holds (default: all of them)
 */
function agentSdksLiveInAgents(from = {}) {
  return {
    name: 'agent-sdks-live-in-agents',
    comment:
      'An agent SDK (Claude Agent SDK, Anthropic, OpenAI) is wrapped by @oppenheimer/backend-agents, the only code that imports one.',
    severity: 'error',
    from,
    to: { path: 'node_modules/(@anthropic-ai/|@openai/agents|openai/)' },
  };
}

/**
 * Test code: a spec, and whatever lives under a `__tests__` folder (its
 * fixtures included). A package's `testing/` folder is not in it: that is a
 * public entrypoint other packages' tests import (`backend-authz`'s
 * `expectAbility`), shipped like any other production file.
 */
const TEST_CODE = '\\.(spec|test)\\.ts$|/__tests__/';

/**
 * Dependency-cruiser rules for a backend package (`packages/backend/*`). A
 * package is a seam the API builds on: it stays inside its own folder, names
 * every package it uses in its package.json, knows nothing of the apps or the
 * console, keeps its tests out of what it ships, and the agent SDKs stay in
 * `agents`, the one package whose job is to wrap them.
 *
 * @param {object} options
 * @param {string} options.name the package's folder under packages/backend
 */
module.exports = function backendPackage({ name }) {
  const forbidden = [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
    },
    {
      name: 'stays-in-its-package',
      comment:
        "A relative import that climbs out of the package reaches into another one's source past its exports. Import the package by its name, and declare it.",
      severity: 'error',
      from: { path: '^src/' },
      to: { dependencyTypes: ['local'], path: '^\\.\\./' },
    },
    {
      name: 'declares-what-it-imports',
      comment:
        "An import of a package this one's package.json does not list resolves only because something else installed it, and breaks the day that changes.",
      severity: 'error',
      from: {},
      to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown'] },
    },
    {
      name: 'resolves',
      comment:
        'An import that resolves to nothing goes past the rules that know a file by its path. It is a file that is not there, one that the package does not export, or one that is newer than its last build: `pnpm turbo run build --filter <package>`.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-dev-dependency-at-runtime',
      comment:
        'Production code that loads a devDependency works here and fails where only dependencies are installed. A type-only import is erased at build and may name one.',
      severity: 'error',
      from: { pathNot: `${TEST_CODE}|/testing/` },
      to: { dependencyTypes: ['npm-dev'], dependencyTypesNot: ['type-only', 'npm-peer'] },
    },
    {
      name: 'no-test-code-at-runtime',
      comment:
        'Production code that reaches a spec or a __tests__ file, directly or through another file, ships test code and breaks when the build leaves tests out. Share it from a testing/ entrypoint instead.',
      severity: 'error',
      from: { path: '^src/', pathNot: TEST_CODE },
      to: { path: TEST_CODE, reachable: true },
    },
    {
      name: 'knows-no-app-or-client',
      comment:
        'A backend package sits below the API and knows none of the apps or the frontend packages; what one needs from it is passed in.',
      severity: 'error',
      from: {},
      to: { path: ['^(\\.\\./){3}apps/', '^\\.\\./\\.\\./frontend/'] },
    },
  ];
  if (name === 'ddd') {
    forbidden.push({
      name: 'ddd-depends-on-nothing',
      comment:
        'The DDD primitives are the bottom of the stack: every backend package and the API build on them, so they import no workspace package.',
      severity: 'error',
      from: {},
      to: { path: '^\\.\\./', pathNot: '/node_modules/' },
    });
  }
  if (name !== 'agents') {
    forbidden.push(agentSdksLiveInAgents());
  }
  return {
    forbidden,
    options: {
      doNotFollow: { path: 'node_modules|^\\.\\./' },
      tsConfig: { fileName: 'tsconfig.json' },
      // 'specify' keeps type-only imports apart from value imports, which
      // no-circular and no-dev-dependency-at-runtime depend on.
      tsPreCompilationDeps: 'specify',
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['import', 'require', 'types', 'default'],
      },
    },
  };
};

module.exports.agentSdksLiveInAgents = agentSdksLiveInAgents;
