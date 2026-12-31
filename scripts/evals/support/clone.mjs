import { Checkout, ROOT } from '../../lib/checkout.mjs';
import { EvalCheckout } from './eval-checkout.mjs';
import { hideEvals } from './hide-evals.mjs';

const BRANCH = 'eval/change';
const LEFT_BY_A_BUILD = ['node_modules', 'dist', '.turbo', '*.tsbuildinfo'];

/**
 * For an agent that commits. A worktree would share our branches and our remote with it: here `main`
 * is where its branch starts, and a push goes nowhere.
 */
export class Clone extends EvalCheckout {
  create(commit) {
    const ours = new Checkout(ROOT);
    ours.git('clone', '--quiet', '--shared', '--no-checkout', ROOT, this.root);
    // Of a shallow checkout like ours in the cloud, a clone has only what a branch of its own reaches.
    this.git('fetch', '--quiet', ROOT, commit);
    this.git('remote', 'set-url', 'origin', 'file:///nonexistent/eval-origin');
    this.git('checkout', '--quiet', '-B', BRANCH, commit);
    this.prepare();
    hideEvals(this.root);
    this.base = this.git('rev-parse', 'HEAD').trim();
    this.git('update-ref', 'refs/remotes/origin/main', this.base);
    this.git('branch', '--quiet', '--force', 'main', this.base);
  }

  /** What an eval changes in it before the agent's branch starts. */
  prepare() {}

  clean() {
    this.git('checkout', '--quiet', '--force', '-B', BRANCH, this.base);
    this.git('clean', '-fdxq', ...LEFT_BY_A_BUILD.flatMap((name) => ['-e', name]));
  }

  /** How many commits the agent made. */
  commits() {
    return Number(this.git('rev-list', '--count', `${this.base}..HEAD`));
  }

  /** Its whole change, what it did not commit included, less the paths `but`. */
  diff(but = []) {
    this.git('add', '--all');
    const diff = this.git(
      'diff',
      '--cached',
      this.base,
      '--',
      '.',
      ...but.map((path) => `:!${path}`),
    );
    this.git('reset', '--quiet');
    return diff;
  }
}
