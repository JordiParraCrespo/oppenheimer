import { arg, evalCommand, flag } from '@oppenheimer/evals-sdk/node';
import { Checkout, ROOT } from '../../lib/checkout.mjs';
import { askAgent, CODING_TOOLS } from './agent.mjs';
import { log } from './run.mjs';

const DEFAULT_MODEL = 'claude-sonnet-5-5';
const DEFAULT_TIMEOUT_MINUTES = 30;
const FLAGS = { ref: 'string', model: 'string', timeout: 'string', keep: 'boolean' };

/** What the agents of `runs` cost, where there were any. */
function costOf(runs) {
  const costs = runs.flatMap(({ turn }) => turn?.agent?.costUsd ?? []);
  return costs.length > 0 ? `, $${costs.reduce((sum, each) => sum + each, 0).toFixed(2)}` : '';
}

/**
 * An eval of Claude Code at work in a throwaway checkout. `cleanCheckout` makes one, for the first
 * run, and cleans it for each; an eval that has several runs at once makes its own.
 *   options: --ref <commit>, --model <id>, --timeout <minutes>, --keep (leave the checkout)
 */
export class AgentEval {
  tools = CODING_TOOLS;
  timeoutMinutes = DEFAULT_TIMEOUT_MINUTES;
  /** What the agent's environment has beside ours. */
  env = {};
  /** Its own, beside those of every eval. */
  flags = {};
  #made;

  constructor(dir) {
    this.dir = dir;
  }

  /** Runs `this.command` on the cases that the command line asks for. */
  async run() {
    throw new Error(`${this.constructor.name} says nothing of what it runs.`);
  }

  /** The `EvalCheckout` at `commit` that the agent works in. */
  checkOut(_commit) {
    throw new Error(`${this.constructor.name} says nothing of where its agent works.`);
  }

  /** What a case's line says beside how many runs were right, and the totals' line of every case. */
  summary(runs) {
    const checks = runs.flatMap((run) => run.checks);
    return `${checks.filter(({ answer }) => answer === 'right').length}/${checks.length} checks`;
  }

  /** What a run's line shows. */
  show({ agent }, _item) {
    return agent ? `${agent.seconds}s $${(agent.costUsd ?? 0).toFixed(2)}` : '';
  }

  get model() {
    return arg('model') ?? DEFAULT_MODEL;
  }

  async start() {
    try {
      await this.run();
    } catch (error) {
      console.error(error);
      process.exitCode = 2;
    } finally {
      if (this.checkout) this.putAway(this.checkout);
    }
  }

  putAway(checkout) {
    if (flag('keep')) log(`kept ${checkout.root}`);
    else checkout.remove();
  }

  /**
   * `evalCommand` for one version of the eval, `mode`, at `ref`, one run after the other unless
   * `parallel` says more. The report names the commit: a branch moves.
   */
  async command({ mode, ref, ...command }) {
    this.commit = new Checkout(ROOT).git('rev-parse', '--verify', `${ref}^{commit}`).trim();
    const at = this.commit === ref ? ref : `${ref} (${this.commit})`;
    await evalCommand({
      dir: this.dir,
      flags: { ...FLAGS, ...this.flags },
      variants: { [mode]: null },
      runs: 1,
      parallel: 1,
      summary: (runs) => `${this.summary(runs)}${costOf(runs)}`,
      show: (turn, item) => this.show(turn, item),
      ...command,
      about: { mode, ref: at, ...command.about },
    });
  }

  /** The checkout as nobody wrote in it. Where it cannot be made it is not tried again: each run is unsure, with the reason. */
  async cleanCheckout() {
    this.#made ??= this.#make();
    await this.#made;
    this.checkout.reset();
    return this.checkout;
  }

  async #make() {
    this.checkout = await this.checkOut(this.commit);
  }

  ask(checkout, prompt) {
    const timeoutMinutes = Number(arg('timeout') ?? this.timeoutMinutes);
    const { model, tools, env } = this;
    return askAgent(checkout.root, prompt, { model, tools, env, timeoutMinutes });
  }
}
