// Imports each specifier in argv as a project that installed neither React nor
// React Query would, and prints what each one did as JSON: the names it
// exports, or the message it failed with. A process of its own, because
// Vite's resolver cannot run inside the VM context a spec has.
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createViteServer } from 'vitest/node';

const ABSENT = /\/node_modules\/(react|react-dom|react-i18next|@tanstack\/react-query)\//;

// Vite resolves a package to its file and leaves the load to Node, and so does
// a dependency that imports React itself, so both arrive here.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    const absent = ABSENT.exec(resolved.url)?.[1];
    if (absent) throw new Error(`Cannot find package '${absent}'`);
    return resolved;
  },
});

const server = await createViteServer({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  configFile: false,
  logLevel: 'silent',
  appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  // CommonJS, which Vite would otherwise read as source because the workspace links it.
  ssr: { external: ['@oppenheimer/shared'] },
});

const outcomes = {};
for (const specifier of process.argv.slice(2)) {
  try {
    outcomes[specifier] = { exports: Object.keys(await server.ssrLoadModule(specifier)) };
  } catch (error) {
    outcomes[specifier] = { error: error.message };
  }
}
await server.close();
process.stdout.write(JSON.stringify(outcomes));
