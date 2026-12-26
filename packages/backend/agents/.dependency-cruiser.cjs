/** Architecture fitness rules. Run with: pnpm --filter @oppenheimer/backend-agents arch */
const backendPackage = require('@oppenheimer/tsconfig/depcruise/backend-package.cjs');

const config = backendPackage({ name: 'agents' });

module.exports = {
  ...config,
  forbidden: [
    ...config.forbidden,
    {
      name: 'sdk-reaches-no-vendor',
      comment:
        'The bot turn SDK (src/sdk/) runs in any Node host: it reaches no agent SDK and no engine built on one, not in its code nor in the types it exports.',
      severity: 'error',
      from: { path: '^src/sdk/', pathNot: '/__tests__/' },
      to: {
        path: ['node_modules/(@anthropic-ai/|@openai/agents|openai/)', '^src/(claude|openai)/'],
        reachable: true,
      },
    },
  ],
};
