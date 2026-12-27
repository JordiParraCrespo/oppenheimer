// For the hooks here and the scripts in `scripts/` that other modules import too.

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Whether node was started with the module at `url`, its `import.meta.url`.
 * Node names a module by where it really is and `process.argv[1]` by what was
 * typed, and through a link to the checkout (`/tmp` is one on macOS) the two
 * differ: a script that compares them does nothing there, and exits 0.
 */
export function isMain(url) {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(url);
  } catch {
    // `node -e`, or a first argument that is no file.
    return false;
  }
}
