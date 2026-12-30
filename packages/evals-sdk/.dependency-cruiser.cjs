/** Architecture fitness rules. Run with: pnpm --filter @oppenheimer/evals-sdk arch */
const { forbidden, options } = require('@oppenheimer/tsconfig/depcruise/portable-package.cjs')();

const TEST_CODE = '/__tests__/';

module.exports = {
  options,
  forbidden: [
    ...forbidden.filter((rule) => rule.name !== 'imports-only-itself'),
    {
      name: 'core-imports-only-itself',
      comment:
        'The core runs inside the API as well as from a script: no package, no Node module, and nothing of the command line in src/node.',
      severity: 'error',
      from: { path: '^src/', pathNot: ['^src/node/', TEST_CODE] },
      to: { pathNot: '^src/(?!node/)' },
    },
    {
      name: 'node-imports-no-package',
      comment: 'The command line takes Node and the core, and no package.',
      severity: 'error',
      from: { path: '^src/node/', pathNot: TEST_CODE },
      to: { pathNot: '^src/', dependencyTypesNot: ['core'] },
    },
  ],
};
