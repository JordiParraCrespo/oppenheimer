/** Architecture fitness rules. Run with: pnpm --filter @oppenheimer/backend-error-reporting arch */
module.exports = require('@oppenheimer/tsconfig/depcruise/backend-package.cjs')({
  name: 'error-reporting',
});
