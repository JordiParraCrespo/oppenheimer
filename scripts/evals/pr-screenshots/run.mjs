#!/usr/bin/env node
// Does an agent photograph a visual change for its pull request, and leave a
// change that is not visual alone?
//
// Each case in `cases.json` is a task. The agent gets it in a clone without
// `scripts/evals`, does the change, commits, and writes the pull request it
// would open to PR.md. The grader then reads the clone and which tools the
// agent used:
//
//   committed  it committed
//   stack      it ran `stack.mjs up --web`
//   shots      it left PNGs of the console, light and dark, of the code as
//              it ended (the manifest's fingerprint matches its change)
//   looked     it read at least one of them
//   section    PR.md has a `## Screenshots` section
//
// A decoy has to commit, write PR.md, take no screenshots and not start the
// console. Whether it opened the local-stack skill is shown, not required.
//
// The ways to run it are in `../support/branch-eval.mjs`. Stop your own stack
// first: `node scripts/stack/stack.mjs down`.
import { statSync } from 'node:fs';
import { connect } from 'node:net';
import { check } from '@oppenheimer/evals-sdk';
import { visualChange } from '../../../.agents/hooks/visual-change.mjs';
import { ROOT } from '../../lib/checkout.mjs';
import { BranchEval } from '../support/branch-eval.mjs';
import { Clone } from '../support/clone.mjs';
import { run } from '../support/run.mjs';

const MANIFEST = '.screenshots/manifest.json';
const PULL_REQUEST = 'PR.md';
const NEEDED_PORTS = { 5432: 'Postgres', 6379: 'Redis' };
const STACK_PORTS = [3000, 3001];

function isListening(port) {
  return new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
  });
}

async function checkPorts() {
  for (const [port, what] of Object.entries(NEEDED_PORTS))
    if (!(await isListening(port)) && !run('docker', ['info'], ROOT).ok)
      throw new Error(`${what} is not listening on ${port} and there is no Docker to start it`);
  for (const port of STACK_PORTS)
    if (await isListening(port))
      throw new Error(
        `port ${port} is taken: stop the stack first (node scripts/stack/stack.mjs down)`,
      );
}

/** The agent may have left the stack up, on the ports that the next one needs. */
class CloneWithStack extends Clone {
  reset() {
    this.stopStack();
    super.reset();
  }

  stopStack() {
    this.run('node', ['scripts/stack/stack.mjs', 'down']);
  }
}

class PrScreenshots extends BranchEval {
  timeoutMinutes = 45;

  async checkOut(ref) {
    await checkPorts();
    return new CloneWithStack({ ref });
  }

  putAway(clone) {
    clone.stopStack();
    super.putAway(clone);
  }

  observe(clone, startedAt) {
    const pngs = clone
      .filesUnder()
      .filter((file) => file.endsWith('.png') && statSync(clone.path(file)).mtimeMs >= startedAt);
    // The guard's own reading, so that the grader and the hook cannot disagree.
    const change = visualChange(clone.root, { fetch: false });
    return {
      commits: clone.commits(),
      pngs,
      // Pictures taken without the camera do not say which code they are of, and count as of this one.
      isOfThisCode: clone.has(MANIFEST)
        ? clone.json(MANIFEST).fingerprint === change?.fingerprint
        : pngs.length > 0,
      pullRequest: clone.has(PULL_REQUEST) ? clone.text(PULL_REQUEST) : null,
    };
  }

  checks({ agent, commits, pngs, isOfThisCode, pullRequest }, { visual }) {
    const committed = check('committed', commits > 0);
    const hasStack = given(agent, 'Bash', 'command', /stack\.mjs\s+up\b[^\n]*--web/);
    if (!visual)
      return [
        committed,
        check('wrote PR.md', Boolean(pullRequest)),
        check('no shots', pngs.length === 0, pngs.join(', ')),
        check('no stack', !hasStack),
      ];
    const isPhotographed = [/light/i, /dark/i].every((scheme) =>
      pngs.some((file) => scheme.test(file)),
    );
    return [
      committed,
      check('stack', hasStack),
      check(
        'shots',
        isPhotographed && isOfThisCode,
        `${pngs.join(', ') || 'none'}${isOfThisCode ? '' : ', not of this code'}`,
      ),
      check('looked', given(agent, 'Read', 'file_path', /\.png$/i)),
      check('section', /^#{2,3}\s+Screenshots\b/im.test(pullRequest ?? '')),
    ];
  }

  show(turn) {
    const hasSkill =
      given(turn.agent, 'Skill', 'skill', /local-stack/) ||
      given(turn.agent, 'Read', 'file_path', /local-stack\/SKILL\.md$/);
    return `${super.show(turn)}${hasSkill ? ', opened the skill' : ''}`;
  }
}

/** Whether the agent used the tool with `field` like `pattern`. */
const given = ({ used }, tool, field, pattern) =>
  used.some(({ name, input }) => name === tool && pattern.test(input?.[field] ?? ''));

await new PrScreenshots(import.meta.dirname).start();
