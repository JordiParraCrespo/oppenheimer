import { CaseEval } from './case-eval.mjs';
import { Clone } from './clone.mjs';

/**
 * An eval that gives an agent a task on a branch of a clone, and reads what it committed and which
 * tools it used. One of its own writes `observe` and `checks`. The ways to run it are in
 * `case-eval.mjs`.
 */
export class BranchEval extends CaseEval {
  tools = ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill'];

  checkOut(commit) {
    return new Clone({ commit });
  }

  /** What `checks` needs of the clone. */
  observe(_clone, _startedAt) {
    throw new Error(`${this.constructor.name} says nothing of what it reads.`);
  }

  promptOf({ task }) {
    return this.promptWith({ task });
  }

  async turn(item) {
    const clone = await this.cleanCheckout();
    const startedAt = Date.now();
    const agent = await this.ask(clone, this.promptOf(item));
    return { agent, ...this.observe(clone, startedAt) };
  }
}
