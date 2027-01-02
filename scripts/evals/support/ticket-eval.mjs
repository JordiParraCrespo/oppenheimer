import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { check } from '@oppenheimer/evals-sdk';
import { arg, flag } from '@oppenheimer/evals-sdk/node';
import { AgentEval } from './agent-eval.mjs';
import { log } from './run.mjs';
import { Worktree } from './worktree.mjs';

const PATCH = '.patch';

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
 *
 * The options are in `agent-eval.mjs`.
 */
export class TicketEval extends AgentEval {
  /** The packages whose dependencies have to be built. */
  packages = [];
  flags = { patch: 'string', reference: 'boolean', control: 'boolean' };

  constructor(dir) {
    super(dir);
    const { tasks, preamble, patchRef } = JSON.parse(readFileSync(join(dir, 'tasks.json'), 'utf8'));
    /** `ticket` keeps its name where a control has an id of its own. */
    this.tasks = tasks.map((task) => ({ ...task, ticket: task.id }));
    Object.assign(this, { preamble, patchRef });
  }

  /** What is right and wrong in `worktree`, where `ticket` was done by changing `files`. */
  checks(_worktree, _ticket, _files) {
    throw new Error(`${this.constructor.name} says nothing of what it checks.`);
  }

  checkOut(commit) {
    return new Worktree({ commit, packages: this.packages });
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
    return { name: 'agent', cases: this.tasks, model: this.model };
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

  async run() {
    const { name, cases, model, isControl = false, ref: startsAt = 'HEAD' } = this.#mode();
    const ref = arg('ref') ?? startsAt;
    /** Each check that a control was held to, and whether one failed it. */
    const isCaught = new Map();
    await this.command({
      mode: name,
      ref,
      about: { ...(model && { model }) },
      cases,
      isCalled: ({ id, ticket }, called) => called === id || called === ticket,
      turn: async (ticket) => {
        log(`▶ ${ticket.id} (${model ?? name})`);
        const worktree = await this.cleanCheckout();
        for (const patch of ticket.patches ?? []) worktree.apply(patch);
        const agent = model && (await this.ask(worktree, `${ticket.prompt}\n\n${this.preamble}`));
        return { ...(agent && { agent }), ...worktree.change() };
      },
      grade: ({ files }, ticket) => {
        const checks = this.checks(this.checkout, ticket, files);
        if (!isControl) return checks;
        for (const { name: held, answer } of checks)
          isCaught.set(held, isCaught.get(held) || answer === 'wrong');
        const failed = checks.filter(({ answer }) => answer === 'wrong');
        const why = failed.map((each) => [each.name, each.why].filter(Boolean).join(': '));
        return [
          { ...check('fails a check', failed.length > 0), why: why.join('\n') || 'none did' },
        ];
      },
      ...(isControl && { summary: undefined }),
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
