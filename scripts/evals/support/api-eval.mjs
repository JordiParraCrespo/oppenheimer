import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { arg, evalCommand } from '@oppenheimer/evals-sdk/node';
import { startEvalRecording } from '../../../.agents/hooks/verification.mjs';
import { ROOT } from '../../lib/checkout.mjs';
import { shortened } from '../../practices/support/text.mjs';
import { log, orUndecided } from './run.mjs';
import { SavedTurns } from './saved-turns.mjs';

/** Of a refusal: one from a proxy is a whole page. */
const LONGEST_REFUSAL = 300;
const DEFAULT_API = 'http://localhost:3000/api';

/**
 * An eval of the product on a running API, which each case is sent to one after the other. Its
 * settings are environment variables with a prefix of its own: `<PREFIX>_API`, and `<PREFIX>_TOKEN`,
 * an API token. One of its own writes `turn` and `checks`.
 *
 *   run.mjs [--case <id>] [--runs <n>]   the cases, once each unless said
 *   run.mjs --grade <report>             a saved report again, without the API
 */
export class ApiEval {
  /** How many of a case's runs have to be right: `most`, or `all`. */
  pass = 'most';

  constructor(dir, prefix) {
    this.dir = dir;
    this.prefix = prefix;
  }

  /** Asks the API what the case is about, and returns what `checks` needs. Throws where it was not answered. */
  async turn(_item) {
    throw new Error(`${this.constructor.name} says nothing of what it asks.`);
  }

  /** What is right and wrong in what `turn` returned. */
  checks(_turn, _item) {
    throw new Error(`${this.constructor.name} says nothing of what it checks.`);
  }

  /** What the report says of what was asked, to tell two of them apart. */
  about() {
    return { api: this.api };
  }

  loadCases() {
    return JSON.parse(readFileSync(join(this.dir, 'cases.json'), 'utf8'));
  }

  setting(name) {
    const variable = `${this.prefix}_${name}`;
    const value = process.env[variable];
    if (!value) throw new Error(`Set ${variable} (README.md).`);
    return value;
  }

  get api() {
    return (process.env[`${this.prefix}_API`] ?? DEFAULT_API).replace(/\/+$/, '');
  }

  /** What the API answers at `path`, or an error with what it said instead. */
  async request(method, path, { headers, body } = {}) {
    const response = await fetch(`${this.api}/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${this.setting('TOKEN')}`, ...headers },
      body,
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`${method} ${path}: ${response.status} ${shortened(text, LONGEST_REFUSAL)}`);
    return text ? JSON.parse(text) : null;
  }

  async run() {
    const path = arg('grade');
    const saved = path && new SavedTurns(path);
    const cases = this.loadCases();
    if (!saved) {
      this.setting('TOKEN');
      // A green exit then answers the verification guard for the change as it is now.
      startEvalRecording(ROOT, basename(this.dir));
    }
    await evalCommand({
      dir: this.dir,
      flags: { grade: 'string' },
      about: saved ? saved.about : this.about(),
      cases,
      variants: { api: null },
      runs: 1,
      parallel: 1,
      pass: this.pass,
      turn: (item) => {
        log(`▶ ${item.id}`);
        return this.turn(item);
      },
      ...saved?.commandFor(cases),
      grade: (turn, item) => this.checks(turn, item),
      summary: this.summary && ((runs) => this.summary(runs)),
      show: this.show && ((turn, item) => this.show(turn, item)),
    });
  }

  async start() {
    await orUndecided(() => this.run());
  }
}
