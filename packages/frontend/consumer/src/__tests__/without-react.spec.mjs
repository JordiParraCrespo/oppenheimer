// JavaScript because it starts a process, and this package has no Node types.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

/** Loads each entry in a process where React and React Query do not resolve. */
async function importWithoutReact(...specifiers) {
  const script = join(import.meta.dirname, 'import-without-react.mjs');
  const { stdout } = await promisify(execFile)(process.execPath, [script, ...specifiers]);
  return JSON.parse(stdout);
}

// Breaks when the kernel entry, or anything a module here imports, reaches the
// React bindings. The bindings are in the list to prove the peers are absent.
it('loads the kernel entry and this package without React or React Query', async () => {
  const outcomes = await importWithoutReact(
    '@oppenheimer/frontend-core/kernel',
    '/src/index.ts',
    '@oppenheimer/frontend-core/react',
  );

  expect(outcomes).toEqual({
    '@oppenheimer/frontend-core/kernel': {
      exports: expect.arrayContaining(['AppError', 'OppenheimerApp', 'TOKENS', 'callApi']),
    },
    '/src/index.ts': { exports: expect.arrayContaining(['consumerModules']) },
    '@oppenheimer/frontend-core/react': {
      error: expect.stringMatching(/^Cannot find package '(react|@tanstack\/react-query)'$/),
    },
  });
}, 30_000);
