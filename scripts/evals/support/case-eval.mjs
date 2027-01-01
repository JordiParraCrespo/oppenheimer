import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arg } from '@oppenheimer/evals-sdk/node';
import { AgentEval } from './agent-eval.mjs';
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
 * An eval of Claude Code whose cases are in `cases.json`, with the prompt they are put in, and whose
 * saved turns can be graded again. One of its own writes `turn` and `checks`.
 *
 *   run.mjs [--case <id>] [--runs <n>]   the agent, on HEAD
 *   run.mjs --ref origin/main            the same cases under the rules of that commit
 *   run.mjs --grade <report>             a saved report again, without the agent
 *
 * The options are in `agent-eval.mjs`.
 */
export class CaseEval extends AgentEval {
  /** How many runs at once, those of one case included. More than one needs a checkout for each. */
  parallel = 1;

  constructor(dir) {
    super(dir);
    Object.assign(this, JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8')));
  }

  /** Has the agent work, and returns what `checks` needs: the checkout is gone when a report is graded again. */
  async turn(_item) {
    throw new Error(`${this.constructor.name} says nothing of what its agent does.`);
  }

  /** What is right and wrong in what `turn` returned. */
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

  /** The prompt with each `{name}` in it replaced. */
  promptWith(values) {
    return this.prompt.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
  }

  async run() {
    this.flags = { ...this.flags, grade: 'string' };
    const path = arg('grade');
    /** Absent where the agent works. */
    this.saved = path && new SavedTurns(path);
    const { saved } = this;
    await this.command({
      mode: 'agent',
      ref: arg('ref') ?? 'HEAD',
      about: { ...(saved ? saved.about : this.aboutAgent()), ...this.aboutGrader() },
      cases: saved ? saved.among(this.cases) : this.cases,
      parallel: this.parallel,
      ...(saved && { runs: saved.runs }),
      turn: async (item, _variant, index) => {
        if (saved) return saved.turn(item, index);
        log(`▶ ${item.id} (${this.model})`);
        return this.turn(item);
      },
      grade: (turn, item) => this.checks(turn, item),
    });
  }
}
