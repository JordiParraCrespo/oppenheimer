import { cpSync } from 'node:fs';
import { Checkout, ROOT } from '../../lib/checkout.mjs';
import { EvalCheckout } from './eval-checkout.mjs';
import { AS_THE_EVAL, hideEvals } from './hide-evals.mjs';
import { run } from './run.mjs';

/** For an agent that commits nothing. */
export class Worktree extends EvalCheckout {
  create(commit) {
    new Checkout(ROOT).git('worktree', 'add', '--quiet', '--detach', this.root, commit);
    hideEvals(this.root);
    this.base = this.git('rev-parse', 'HEAD').trim();
  }

  clean() {
    this.git('reset', '--hard', '--quiet', this.base);
    this.git('clean', '-fdq');
  }

  /** Commits what is in the `folders`, each file at its own path in there, and returns the commit. */
  commit(message, folders) {
    for (const folder of folders) cpSync(folder, this.root, { recursive: true });
    this.git('add', '--all');
    this.git(...AS_THE_EVAL, 'commit', '--no-verify', '--quiet', '--message', message);
    return this.git('rev-parse', 'HEAD').trim();
  }

  apply(patch) {
    this.git('apply', '--whitespace=nowarn', patch);
  }

  /** What was changed since the reset, new files included. */
  change() {
    this.git('add', '--all', '--intent-to-add', '.');
    const files = this.git('diff', '--name-only', 'HEAD').split('\n').filter(Boolean);
    return { files, diff: this.git('diff', 'HEAD') };
  }

  remove() {
    run('git', ['worktree', 'remove', '--force', this.root], ROOT);
    super.remove();
  }
}
