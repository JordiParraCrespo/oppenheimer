import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What SWC compiles by: it reads these itself, so Vitest's own key leaves them out. */
const COMPILER_SETTINGS = [
  './tsconfig.json',
  '../../packages/tsconfig/tsconfig.nestjs.json',
  '../../packages/tsconfig/tsconfig.base.json',
];

/**
 * Keeps what SWC compiled for one run for the next one on this machine. An entry
 * is found by the source's content, the Vitest config and the lockfile, and the
 * folder by the compiler's settings, so an edit of any of them compiles again.
 * Tests always run: only the compiling is spared.
 *
 * Each suite has a folder of its own, because the two run side by side and
 * Vitest empties a folder when the lockfile has changed. On GitHub every run
 * starts from nothing, so there the cache would only cost the writing.
 */
export function moduleCache(suite: 'unit' | 'integration') {
  const settings = createHash('sha1');
  for (const path of COMPILER_SETTINGS) {
    settings.update(readFileSync(fileURLToPath(new URL(path, import.meta.url))));
  }
  return {
    fsModuleCache: !process.env.CI,
    fsModuleCachePath: `./node_modules/.vitest-cache/${suite}-${settings.digest('hex').slice(0, 12)}`,
  };
}
