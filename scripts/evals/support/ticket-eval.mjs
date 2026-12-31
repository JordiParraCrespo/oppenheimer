import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { check } from '@oppenheimer/evals-sdk';
import { arg, evalCommand, flag } from '@oppenheimer/evals-sdk/node';
import { askAgent, CODING_TOOLS } from './agent.mjs';
import { log } from './run.mjs';
import { Worktree } from './worktree.mjs';

const DEFAULT_MODEL = 'claude-sonnet-5-5';
const DEFAULT_TIMEOUT_MINUTES = 30;
const PATCH = '.patch';
const FLAGS = {
  ref: 'string',
  model: 'string',
  timeout: 'string',
  patch: 'string',
  reference: 'boolean',
  control: 'boolean',
  keep: 'boolean',
};

/** What `make` makes, made at the first call. When that fails, every call fails with it, at once. */
function once(make) {
  let made;
  return () => {
    made ??= attempt(make);
    if (made.error) throw made.error;
    return made.value;
  };
}

function attempt(make) {
  try {
    return { value: make() };
  } catch (error) {
    return { error };
  }
}

/**
 * An eval that gives an agent a ticket in a worktree and checks the code it leaves. The tickets are
 * in `tasks.json`. An eval of its own names what it builds and writes `checks`.
 *
 *   run.mjs [--case <ticket>] [--runs <n>]   the agent
 *   run.mjs --reference                      reference/<ticket>.patch: every check is right
 *   run.mjs --control                        controls/<ticket>.<what is wrong>.patch, on the reference:
 *                                            each fails a check, and each check fails under one;
 *                                            `--case` takes a ticket, or a control by its file's name
 *   run.mjs --patch <file> --case <ticket>   a saved diff
 *   options: --ref <commit>, --model <id>, --timeout <minutes>, --keep (leave the worktree)
 */
export class TicketEval {
  /** The packages whose dependencies have to be built. */
  packages = [];
  tools = CODING_TOOLS;

  constructor(dir) {
    this.dir = dir;
    const { tasks, preamble, patchRef } = JSON.parse(readFileSync(join(dir, 'tasks.json'), 'utf8'));
    /** `ticket` keeps its name where a control has an id of its own. */
    this.tasks = tasks.map((task) => ({ ...task, ticket: task.id }));
    Object.assign(this, { preamble, patchRef });
  }

  /** What is right and wrong in `worktree`, where `ticket` was done by changing `files`. */
  checks(_worktree, _ticket, _files) {
    throw new Error(`${this.constructor.name} says nothing of what it checks.`);
  }

  /** What a ticket's line says beside how many runs were right. */
  summary(runs) {
    const checks = runs.flatMap((run) => run.checks);
    return `${checks.filter(({ answer }) => answer === 'right').length}/${checks.length} checks`;
  }

  async start() {
    try {
      await this.#run(this.#mode());
    } catch (error) {
      console.error(error);
      process.exitCode = 2;
    } finally {
      if (this.worktree) this.#putAway(this.worktree);
    }
  }

  #putAway(worktree) {
    if (flag('keep')) log(`kept ${worktree.root}`);
    else worktree.remove();
  }

  #mode() {
    const patch = arg('patch');
    if (patch && !arg('case')) throw new Error('--patch needs --case');
    if (patch) return { name: 'patch', cases: this.#withPatches(() => [resolve(patch)]) };
    if (flag('reference'))
      return {
        name: 'reference',
        ref: this.patchRef,
        cases: this.#withPatches((ticket) => [this.#reference(ticket)]),
      };
    if (flag('control'))
      return { name: 'control', ref: this.patchRef, cases: this.#controls(), isControl: true };
    const model = arg('model') ?? DEFAULT_MODEL;
    return { name: 'agent', cases: this.tasks, model };
  }

  #withPatches(patchesOf) {
    return this.tasks.map((ticket) => ({ ...ticket, patches: patchesOf(ticket) }));
  }

  #reference({ ticket }) {
    return join(this.dir, 'reference', `${ticket}${PATCH}`);
  }

  #controls() {
    const folder = join(this.dir, 'controls');
    const files = readdirSync(folder).filter((file) => file.endsWith(PATCH));
    return this.tasks.flatMap((ticket) =>
      files
        .filter((file) => file.startsWith(`${ticket.id}.`))
        .map((file) => ({
          ...ticket,
          id: file.slice(0, -PATCH.length),
          patches: [this.#reference(ticket), join(folder, file)],
        })),
    );
  }

  async #run({ name, cases, model, isControl = false, ref: startsAt = 'HEAD' }) {
    const ref = arg('ref') ?? startsAt;
    const timeoutMinutes = Number(arg('timeout') ?? DEFAULT_TIMEOUT_MINUTES);
    const setUp = once(() => {
      this.worktree = new Worktree({ ref, packages: this.packages });
    });
    /** Each check that a control was held to, and whether one failed it. */
    const isCaught = new Map();
    await evalCommand({
      dir: this.dir,
      about: { mode: name, ref, ...(model && { model }) },
      flags: FLAGS,
      cases,
      isCalled: ({ id, ticket }, called) => called === id || called === ticket,
      variants: { [name]: null },
      runs: 1,
      // They share the worktree.
      parallel: 1,
      turn: async (ticket) => {
        log(`▶ ${ticket.id} (${model ?? name})`);
        setUp();
        this.worktree.reset();
        for (const patch of ticket.patches ?? []) this.worktree.apply(patch);
        const prompt = `${ticket.prompt}\n\n${this.preamble}`;
        const agent =
          model &&
          askAgent(this.worktree.root, prompt, { model, tools: this.tools, timeoutMinutes });
        return { ...(agent && { agent }), ...this.worktree.change() };
      },
      grade: ({ files }, ticket) => {
        const checks = this.checks(this.worktree, ticket, files);
        if (!isControl) return checks;
        for (const { name: held, answer } of checks)
          isCaught.set(held, isCaught.get(held) || answer === 'wrong');
        const failed = checks.filter(({ answer }) => answer === 'wrong');
        const why = failed.map((each) => [each.name, each.why].filter(Boolean).join(': '));
        return [
          { ...check('fails a check', failed.length > 0), why: why.join('\n') || 'none did' },
        ];
      },
      ...(!isControl && { summary: (runs) => this.summary(runs) }),
      show: ({ agent }) => (agent ? `${agent.seconds}s $${(agent.costUsd ?? 0).toFixed(2)}` : ''),
    });
    if (isControl && !arg('case')) this.#reportUncaught(isCaught);
  }

  /** A check that no control fails cannot catch anything yet. */
  #reportUncaught(isCaught) {
    const never = [...isCaught].filter(([, wasCaught]) => !wasCaught).map(([name]) => name);
    console.log(`${isCaught.size - never.length}/${isCaught.size} checks failed under a control`);
    for (const name of never) console.log(`  never failed: ${name}`);
    if (never.length > 0) process.exitCode ||= 1;
  }
}
