import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arg } from '@oppenheimer/evals-sdk/node';
import { AgentEval } from './agent-eval.mjs';
import { Clone } from './clone.mjs';
import { log } from './run.mjs';

/** The turns of a saved report, in the place of new ones. */
class SavedTurns {
  constructor(path) {
    const {
      results,
      runs,
      verdict: _,
      verdicts: _each,
      comparison: _between,
      ...about
    } = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(results)) throw new Error(`${path} is no report of an eval on the SDK.`);
    Object.assign(this, { results, runs, about: { ...about, mode: 'graded again' } });
  }

  /** Those of `cases` that it has. */
  among(cases) {
    const ids = new Set(this.results.map(({ caseId }) => caseId));
    for (const id of ids)
      if (!cases.some((item) => item.id === id)) log(`left out: ${id} is no case any more`);
    return cases.filter(({ id }) => ids.has(id));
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
 *
 * The options are in `agent-eval.mjs`.
 */
export class BranchEval extends AgentEval {
  tools = ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Skill'];

  constructor(dir) {
    super(dir);
    Object.assign(this, JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8')));
  }

  checkOut(commit) {
    return new Clone({ commit });
  }

  /** What `checks` needs of the clone, for the report: it is gone when a report is graded again. */
  observe(_clone, _startedAt) {
    throw new Error(`${this.constructor.name} says nothing of what it reads.`);
  }

  /** What is right and wrong in what `observe` read and in `agent`. */
  checks(_turn, _item) {
    throw new Error(`${this.constructor.name} says nothing of what it checks.`);
  }

  /** What the report says of the agent, to tell two of them apart. */
  aboutAgent() {
    return { model: this.model };
  }

  /** What it says of how a turn is graded, which `--grade` may do otherwise. */
  aboutGrader() {
    return {};
  }

  promptOf({ task }) {
    return this.prompt.replace('{task}', () => task);
  }

  async run() {
    this.flags = { ...this.flags, grade: 'string' };
    const path = arg('grade');
    /** Absent where the agent works. */
    this.saved = path && new SavedTurns(path);
    const { saved } = this;
    const ref = arg('ref') ?? 'HEAD';
    await this.command({
      mode: 'agent',
      ref,
      about: { ...(saved ? saved.about : this.aboutAgent()), ...this.aboutGrader() },
      cases: saved ? saved.among(this.cases) : this.cases,
      ...(saved && { runs: saved.runs }),
      turn: async (item, _variant, index) => (saved ? saved.turn(item, index) : this.#turn(item)),
      grade: (turn, item) => this.checks(turn, item),
    });
  }

  async #turn(item) {
    log(`▶ ${item.id} (${this.model})`);
    const clone = await this.cleanCheckout();
    const startedAt = Date.now();
    const agent = this.ask(this.promptOf(item));
    return { agent, ...this.observe(clone, startedAt) };
  }
}
