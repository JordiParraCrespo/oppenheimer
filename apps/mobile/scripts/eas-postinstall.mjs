// On an EAS Build worker, build the workspace packages the app imports
// (`app.config.ts` and the bundle read their `dist/`), which a fresh checkout
// does not have. A local install skips it: `pnpm turbo run build` covers it.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.EAS_BUILD === 'true') {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  execFileSync('pnpm', ['exec', 'turbo', 'run', 'build', '--filter=@oppenheimer/mobile^...'], {
    cwd: root,
    stdio: 'inherit',
  });
}
