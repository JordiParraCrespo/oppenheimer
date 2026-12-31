import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Checkout } from '../../lib/checkout.mjs';
import { log, run } from './run.mjs';

/**
 * A throwaway checkout of this repository for the agent under test. Which kind it is says `create`,
 * which leaves it at `ref` without the evals; `reset` puts it back between two runs.
 */
export class EvalCheckout extends Checkout {
  /** The dependencies of `packages` are built, or without one every package. */
  constructor({ ref, packages = [] }) {
    const scratch = mkdtempSync(join(tmpdir(), 'eval-'));
    super(join(scratch, 'checkout'));
    /** Outside the checkout, for what the agent must not find. */
    this.scratch = scratch;
    this.packages = packages;
    try {
      this.create(ref);
      log(`checkout ${this.root} at ${ref}`);
      this.must('pnpm', 'install', '--frozen-lockfile', '--prefer-offline');
      this.build();
    } catch (error) {
      this.remove();
      throw error;
    }
  }

  create(_ref) {
    throw new Error(`${this.constructor.name} does not say how it is made.`);
  }

  run(command, args, options) {
    return run(command, args, this.root, options);
  }

  /** For what the eval itself needs, which is no failure of the agent. */
  must(command, ...args) {
    const { ok, tail } = this.run(command, args);
    if (!ok) throw new Error(`${command} ${args.join(' ')} failed:\n${tail}`);
  }

  build() {
    this.must(
      'pnpm',
      'turbo',
      'run',
      'build',
      ...this.packages.map((name) => `--filter=${name}^...`),
    );
  }

  /** The builds are ignored by git, and still hold what the last run changed in a dependency. */
  reset() {
    this.clean();
    this.build();
  }

  remove() {
    rmSync(this.scratch, { recursive: true, force: true });
  }
}
