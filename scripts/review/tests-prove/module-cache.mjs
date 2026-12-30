import { readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The modules Vitest has transformed, kept for the next lane and the next run. */
export const moduleCacheOf = (root) => join(root, 'node_modules/.cache/tests-prove');

const DAY_MS = 24 * 60 * 60_000;
const KEPT_DAYS = 3;
/** A module, or one whose writer was killed. The rest is what Vitest knows about the whole. */
const MODULE = /^([0-9a-f]{40}|\.tmp-.*)$/;

/**
 * Drops the modules no run has read for some days: every version of every file
 * leaves one. It looks at them once a day, since there are tens of thousands.
 */
export function dropUnused(root) {
  const now = Date.now();
  const cache = moduleCacheOf(root);
  const lastLook = join(cache, '.last-look');
  if (now - lastUseOf(lastLook) < DAY_MS || !statSync(cache, { throwIfNoEntry: false })) return;
  for (const name of readdirSync(cache).filter((name) => MODULE.test(name))) {
    const path = join(cache, name);
    if (now - lastUseOf(path) > KEPT_DAYS * DAY_MS) rmSync(path, { force: true });
  }
  writeFileSync(lastLook, '');
}

/** Where the disk does not note when a file was read, that is when it was written. */
function lastUseOf(path) {
  const stats = statSync(path, { throwIfNoEntry: false });
  return stats ? Math.max(stats.atimeMs, stats.mtimeMs) : 0;
}
