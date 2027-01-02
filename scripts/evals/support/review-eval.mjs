import { CaseEval } from './case-eval.mjs';

/** A reader of the repository. What it may run of the checks, an eval adds. */
const REVIEW_TOOLS = [
  'Read',
  'Glob',
  'Grep',
  'Bash(node:*)',
  'Bash(git diff:*)',
  'Bash(git log:*)',
  'Bash(git show:*)',
  'Bash(git rev-parse:*)',
  'Bash(ls:*)',
  'Bash(cat:*)',
  'Bash(grep:*)',
  'Bash(sed -n:*)',
  'Bash(wc:*)',
];

/**
 * An eval that commits a change with a known defect, or the same change done right, and reads what a
 * reviewer says of it. The files of a change are laid at their own paths. One of its own writes
 * `plant` and `checks`. The ways to run it are in `case-eval.mjs`.
 */
export class ReviewEval extends CaseEval {
  tools = REVIEW_TOOLS;

  /** Commits the change of `item` in `worktree`, and returns what the prompt says of it. */
  plant(_worktree, _item) {
    throw new Error(`${this.constructor.name} says nothing of what is reviewed.`);
  }

  async turn(item) {
    return this.review(await this.cleanCheckout(), item);
  }

  async review(worktree, item) {
    const prompt = this.promptWith(this.plant(worktree, item));
    return { agent: await this.ask(worktree, prompt) };
  }
}
