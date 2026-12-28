/** Architecture fitness rules. Run with: pnpm --filter @oppenheimer/frontend-web arch */
module.exports = require('@oppenheimer/tsconfig/depcruise/frontend-kit.cjs')({
  leaves: [
    'platform',
    'theme',
    'i18n',
    'analytics',
    'error-reporting',
    'forms',
    'markdown',
    'dictation',
    'chat',
    'desktop',
    'stats',
    'visual',
    'launch',
    'stats',
  ],
  middle: ['layout', 'pairing'],
  top: ['shell', 'auth'],
});
