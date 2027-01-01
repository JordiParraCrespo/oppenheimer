import { globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../../../.agents/hooks/branch.mjs';

const EVALS = 'scripts/evals';
/** A machine may have no name for whoever commits, or ask for a passphrase to sign with. */
export const AS_THE_EVAL = [
  ...['-c', 'user.name=eval', '-c', 'user.email=eval@local'],
  ...['-c', 'commit.gpgsign=false'],
];

/**
 * Commits the checkout at `dir` without the evals. The agent under test then finds the answers
 * neither in a file nor in its own `git diff`.
 *
 * The practices keep a count for files of the evals too, and a count for a file that is gone fails
 * the check at the end of the agent's task. So those counts go with the files.
 */
export function hideEvals(dir) {
  rmSync(join(dir, EVALS), { recursive: true, force: true });
  // A commit from before the practices has none, and one from before their areas has them at the root.
  for (const name of globSync('scripts/practices/**/*.ledger.json', { cwd: dir })) {
    const ledger = join(dir, name);
    const counts = Object.entries(JSON.parse(readFileSync(ledger, 'utf8')));
    const left = counts.filter(([path]) => !path.startsWith(`${EVALS}/`));
    // An empty one is removed, as `scripts/checks/repo/practices.mjs --shrink` does.
    if (left.length === 0) rmSync(ledger);
    else writeFileSync(ledger, `${JSON.stringify(Object.fromEntries(left), null, 2)}\n`);
  }
  git(dir, ...AS_THE_EVAL, 'commit', '--no-verify', '-qam', 'eval: hide the evals');
}
