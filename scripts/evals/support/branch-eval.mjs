import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arg } from '@oppenheimer/evals-sdk/node';
import { AgentEval } from './agent-eval.mjs';
import { Clone } from './clone.mjs';
import { log } from './run.mjs';

/** The turns of a saved report, in the place of new ones. */
class SavedTurns {
  constructor(path) {
    const { results, runs, mode, ref, model } = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(results)) throw new Error(`${path} is no report of an eval on the SDK.`);
    Object.assign(this, { results, runs, about: { mode: `${mode}, graded again`, ref, model } });
  }

  has({ id }) {
    return this.results.some(({ caseId }) => caseId === id);
  }

  turn({ id }, index) {
    const saved = this.results.find((run) => run.caseId === id && run.index === index);
    if (!saved?.turn) throw new Error(`the report has no such turn: ${saved?.checks[0].why}`);
    return saved.turn;
  }
}

/**
 * An eval that gives an agent a task on a branch of a clone, and reads what it committed and which
 * tools it used. The tasks are in `cases.json`. An eval of its own writes `observe` and `checks`.
 *
 *   run.mjs [--case <id>] [--runs <n>]   the agent, on HEAD
 *   run.mjs --ref origin/main            the same tasks under the rules of that commit
 *   run.mjs --grade <report>             a saved report again, without the agent
 */
export class BranchEval extends AgentEval {
  tools = ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill'];

  constructor(dir) {
    super(dir);
    Object.assign(this, JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8')));
  }

  checkOut(ref) {
    return new Clone({ ref });
  }

  /** What `checks` needs of the clone, for the report: it is gone when a report is graded again. */
  observe(_clone, _startedAt) {
    throw new Error(`${this.constructor.name} says nothing of what it reads.`);
  }

  /** What is right and wrong in what `observe` read and in `agent`. */
  checks(_turn, _item) {
    throw new Error(`${this.constructor.name} says nothing of what it checks.`);
  }

  promptOf({ task }) {
    return this.prompt.replace('{task}', () => task);
  }

  async run() {
    this.flags = { ...this.flags, grade: 'string' };
    const path = arg('grade');
    const saved = path && new SavedTurns(path);
    const ref = arg('ref') ?? 'HEAD';
    await this.command({
      mode: 'agent',
      ref,
      about: saved ? saved.about : { model: this.model },
      cases: saved ? this.cases.filter((item) => saved.has(item)) : this.cases,
      ...(saved && { runs: saved.runs }),
      turn: async (item, _variant, index) =>
        saved ? saved.turn(item, index) : this.#turn(item, ref),
      grade: (turn, item) => this.checks(turn, item),
    });
  }

  async #turn(item, ref) {
    log(`▶ ${item.id} (${this.model})`);
    const clone = await this.cleanCheckout(ref);
    const startedAt = Date.now();
    const agent = this.ask(this.promptOf(item));
    return { agent, ...this.observe(clone, startedAt) };
  }
}
