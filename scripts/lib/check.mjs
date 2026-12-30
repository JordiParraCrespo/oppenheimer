/**
 * What the checks built on this class have in common: how each is started, what
 * it prints and how it ends. Such a check only says what it looks for:
 *
 *   class Licenses extends Check {
 *     name = 'Licenses';
 *     advice = 'See LICENSE.md';
 *     problems() { return this.checkout.has('LICENSE') ? [] : ['LICENSE is missing']; }
 *     summary() { return 'the licence is there'; }
 *   }
 *   await Licenses.runIfMain(import.meta.url);
 */
import { parseArgs } from 'node:util';
import { isMain } from '../../.agents/hooks/is-main.mjs';
import { Checkout } from './checkout.mjs';
import { counted } from './text.mjs';

export const EXIT = { passed: 0, failed: 1, couldNotRun: 2 };

/** Why a check cannot answer, for whoever started it: no stack trace, and not the exit code of a problem found. */
export class CannotRun extends Error {}

export class Check {
  /** What the check is called in what it prints. */
  name = this.constructor.name;
  /** What to do about a problem, below the last one. */
  advice = '';
  /** What else it answers to, as `parseArgs` takes it. */
  options = {};
  /** What it was started with, by the name in `options`. */
  asked = {};

  constructor(checkout = new Checkout()) {
    this.checkout = checkout;
  }

  /** Reads what both the problems and another answer need, once the options are known to be right. */
  prepare() {}

  /** A sentence for each thing that is wrong. */
  problems() {
    throw new Error(`${this.name} does not say what it looks for`);
  }

  /** What was looked at, for a run that found nothing. Asked after `problems`. */
  summary() {
    return 'nothing wrong';
  }

  /** Answers a call that asks for something else than the problems, and says whether it did. */
  answersInstead() {
    return false;
  }

  /** Runs the check with a command line, prints what it found, and answers with the exit code. */
  async run(args = []) {
    try {
      this.asked = this.#read(args);
      await this.prepare();
      if (await this.answersInstead()) return EXIT.passed;
      const problems = await this.problems();
      if (problems.length === 0) {
        console.log(`${this.name}: ${this.summary()}.`);
        return EXIT.passed;
      }
      this.print(problems);
      return EXIT.failed;
    } catch (error) {
      if (!(error instanceof CannotRun)) throw error;
      console.error(`${this.name}: ${error.message}`);
      return EXIT.couldNotRun;
    }
  }

  print(problems) {
    const lines = problems.map((problem) => `  ✖ ${problem}`);
    console.error(`${this.name}: ${counted(problems.length, 'problem')}\n\n${lines.join('\n')}`);
    if (this.advice) console.error(`\n${this.advice}`);
  }

  #read(args) {
    // `pnpm <script> -- --flag` hands the `--` on, and a flag after one is read as a name.
    const own = args.filter((arg) => arg !== '--');
    try {
      return parseArgs({ args: own, options: this.options }).values;
    } catch (error) {
      throw new CannotRun(error.message);
    }
  }

  /** Runs the check when node was started with its file, and not when a test imports it. */
  static async runIfMain(url) {
    if (isMain(url)) process.exitCode = await new this().run(process.argv.slice(2));
  }
}
