import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Checkout, ROOT } from '../../lib/checkout.mjs';
import { hideEvals } from './hide-evals.mjs';
import { log, run } from './run.mjs';

/**
 * A throwaway worktree of this repository for the agent under test, without the evals. It is
 * installed once; `reset` puts it back and builds what the grader needs.
 */
export class Worktree extends Checkout {
  /** `packages` are those whose dependencies the grader needs built. */
  constructor({ ref, packages }) {
    const scratch = mkdtempSync(join(tmpdir(), 'eval-'));
    super(join(scratch, 'worktree'));
    /** Outside the worktree, for what the agent must not find. */
    this.scratch = scratch;
    this.packages = packages;
    try {
      new Checkout(ROOT).git('worktree', 'add', '--quiet', '--detach', this.root, ref);
      log(`worktree ${this.root} at ${ref}`);
      hideEvals(this.root);
      this.must('pnpm', 'install', '--frozen-lockfile', '--prefer-offline');
      this.buildDependencies();
    } catch (error) {
      this.remove();
      throw error;
    }
  }

  run(command, args, options) {
    return run(command, args, this.root, options);
  }

  /** For what the eval itself needs, which is no failure of the agent. */
  must(command, ...args) {
    const { ok, tail } = this.run(command, args);
    if (!ok) throw new Error(`${command} ${args.join(' ')} failed:\n${tail}`);
  }

  buildDependencies() {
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
    this.git('reset', '--hard', '--quiet');
    this.git('clean', '-fdq');
    this.buildDependencies();
  }

  apply(patch) {
    this.git('apply', '--whitespace=nowarn', patch);
  }

  /** What was changed since the reset, new files included. */
  change() {
    this.git('add', '--all', '--intent-to-add', '.');
    const files = this.git('diff', '--name-only', 'HEAD').split('\n').filter(Boolean);
    return { files, diff: this.git('diff', 'HEAD') };
  }

  remove() {
    run('git', ['worktree', 'remove', '--force', this.root], ROOT);
    rmSync(this.scratch, { recursive: true, force: true });
  }
}
