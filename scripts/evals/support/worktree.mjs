import { Checkout, ROOT } from '../../lib/checkout.mjs';
import { EvalCheckout } from './eval-checkout.mjs';
import { hideEvals } from './hide-evals.mjs';
import { run } from './run.mjs';

/** For an agent that changes files and commits nothing. */
export class Worktree extends EvalCheckout {
  create(commit) {
    new Checkout(ROOT).git('worktree', 'add', '--quiet', '--detach', this.root, commit);
    hideEvals(this.root);
  }

  clean() {
    this.git('reset', '--hard', '--quiet');
    this.git('clean', '-fdq');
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
