/** Architecture fitness rules. Run with: pnpm --filter @oppenheimer/shared arch */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment:
        'Type-only imports included: the shared package is where every app starts reading, and a cycle has no first file. Move what both need to a file that imports neither (agents/definition.ts).',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules|^\\.\\./' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
  },
};
