import { readFileSync } from 'node:fs';
import { log } from './run.mjs';

/** The turns of a saved report, in the place of new ones. */
export class SavedTurns {
  constructor(path) {
    const {
      results,
      runs,
      verdict: _,
      verdicts: _each,
      comparison: _between,
      ...about
    } = JSON.parse(readFileSync(path, 'utf8'));
    // The runners before the SDK had `results` too, of another shape.
    if (!results?.every?.(({ caseId }) => caseId))
      throw new Error(`${path} is no report of an eval on the SDK.`);
    Object.assign(this, { results, runs, about: { ...about, mode: 'graded again' } });
  }

  /** Those of `cases` that it has. */
  among(cases) {
    const ids = new Set(this.results.map(({ caseId }) => caseId));
    for (const id of ids)
      if (!cases.some((item) => item.id === id)) log(`left out: ${id} is no case any more`);
    return cases.filter(({ id }) => ids.has(id));
  }

  /** What of an eval's command they answer, where its cases are `cases`. */
  commandFor(cases) {
    return {
      cases: this.among(cases),
      runs: this.runs,
      turn: async (item, _variant, index) => this.turn(item, index),
    };
  }

  turn({ id }, index) {
    const saved = this.results.find((run) => run.caseId === id && run.index === index);
    if (!saved?.turn) throw new Error(`the report has no such turn: ${saved?.checks[0].why}`);
    return saved.turn;
  }
}
