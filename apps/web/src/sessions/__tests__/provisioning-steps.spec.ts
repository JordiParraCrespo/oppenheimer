import type { SessionStartStep } from '@oppenheimer/frontend-consumer';
import { describe, expect, it } from 'vitest';
import { echoTranslator } from '@/__tests__/support/echo-translator';
import { provisioningSteps, startLine } from '../session-pane/lib/provisioning-steps';

/**
 * A step says what it is doing while it runs and what came of it once it
 * lands. This file only turns the consumer's steps into `Stepper` rows.
 */

// Key plus arguments, so an assertion reads which string and with what.
const t = echoTranslator((key, args) => (args ? `${key}${JSON.stringify(args)}` : key));

const step = (
  id: SessionStartStep['id'],
  state: SessionStartStep['state'],
  durationMs: number | null = null,
  download = false,
): SessionStartStep => ({ id, state, durationMs, download });

const context = {
  host: 'studio',
  hostOffline: false,
  repo: 'xrp-mobile',
  branch: 'oppenheimer/amber-ember',
  agent: 'Claude Code',
  failure: null,
};

describe('provisioningSteps', () => {
  it('labels each step with the thing it acts on', () => {
    const [host, clone, , agent] = provisioningSteps(
      [
        step('host', 'running'),
        step('clone', 'pending'),
        step('worktree', 'pending'),
        step('agent', 'pending'),
      ],
      context,
      t,
    );
    expect(host.label).toContain('"host":"studio"');
    expect(clone.label).toContain('"repo":"xrp-mobile"');
    expect(agent.label).toContain('"agent":"Claude Code"');
  });

  it('says a first clone is a download, not the fetch a later session makes', () => {
    const [first] = provisioningSteps([step('clone', 'running', null, true)], context, t);
    const [later] = provisioningSteps([step('clone', 'running')], context, t);
    expect(first.meta).toBe('sessions.provisioning.steps.clone.downloading');
    expect(later.meta).toBe('sessions.provisioning.steps.clone.doing');
  });

  it('says what a running step is doing, and nothing under a pending one', () => {
    const [clone, worktree] = provisioningSteps(
      [step('clone', 'running'), step('worktree', 'pending')],
      context,
      t,
    );
    expect(clone.meta).toBe('sessions.provisioning.steps.clone.doing');
    expect(worktree.meta).toBeUndefined();
  });

  it('says the host is away under a host step nobody has reported', () => {
    const [host] = provisioningSteps(
      [step('host', 'pending')],
      { ...context, hostOffline: true },
      t,
    );
    expect(host.meta).toContain('steps.host.offline');
  });

  it('shows the duration the host measured for a landed clone', () => {
    const [clone] = provisioningSteps([step('clone', 'done', 1340)], context, t);
    expect(clone.meta).toBe('sessions.provisioning.took{"seconds":"1.3"}');
  });

  it('names the branch once the worktree is on it', () => {
    const [worktree] = provisioningSteps([step('worktree', 'done', 200)], context, t);
    expect(worktree.meta).toBe('oppenheimer/amber-ember');
  });

  it("puts the host's own words under the step that failed", () => {
    const [clone] = provisioningSteps(
      [step('clone', 'failed')],
      { ...context, failure: 'repository not found' },
      t,
    );
    expect(clone.meta).toBe('repository not found');
  });
});

/**
 * A folder session clones nothing and makes no branch: its start reads
 * host, open the folder, start — never a clone or a worktree it does not
 * do.
 */
describe('provisioningSteps for a folder session', () => {
  const folder = { ...context, folder: '/home/jordi/code/atlas' };

  it('draws the host, the folder and the agent, and no clone or worktree', () => {
    const steps = provisioningSteps(
      [
        step('host', 'done'),
        step('clone', 'pending'),
        step('worktree', 'pending'),
        step('agent', 'pending'),
      ],
      folder,
      t,
    );

    expect(steps.map((row) => row.id)).toEqual(['host', 'open', 'agent']);
    expect(steps[1]?.label).toContain('"path":"/home/jordi/code/atlas"');
    expect(steps[1]?.state).toBe('running');
  });

  it('marks the folder open once the agent is starting', () => {
    const [, open] = provisioningSteps([step('host', 'done'), step('agent', 'running')], folder, t);
    expect(open?.state).toBe('done');
    expect(open?.meta).toBe('sessions.provisioning.steps.open.done');
  });

  it('starts a shell for the blank terminal', () => {
    const steps = provisioningSteps(
      [step('host', 'pending'), step('agent', 'pending')],
      { ...folder, shell: true },
      t,
    );
    expect(steps.at(-1)?.label).toBe('sessions.provisioning.steps.agent.shell');
    expect(steps[1]?.state).toBe('pending');
  });
});

/**
 * A cloud session runs at its vendor, not in tmux; Antigravity and Codex also
 * clone nothing on the host, so their start reads host then agent — never two
 * empty clone/branch rows above a tmux label.
 */
describe('provisioningSteps for a cloud session', () => {
  it('omits clone and worktree for a cloud session that skips checkout and says cloud instead of tmux', () => {
    const steps = provisioningSteps(
      [
        step('host', 'done'),
        step('clone', 'pending'),
        step('worktree', 'pending'),
        step('agent', 'running'),
      ],
      { ...context, agent: 'Antigravity', cloud: true, skipsCheckout: true },
      t,
    );
    expect(steps.map((row) => row.id)).toEqual(['host', 'agent']);
    expect(steps[1]?.meta).toBe('sessions.provisioning.steps.agent.doingCloud');
  });

  it('carries a pre-agent failure onto the agent row when checkout steps are omitted', () => {
    const steps = provisioningSteps(
      [
        step('host', 'done'),
        step('clone', 'failed'),
        step('worktree', 'pending'),
        step('agent', 'pending'),
      ],
      {
        ...context,
        agent: 'Antigravity',
        cloud: true,
        skipsCheckout: true,
        failure: 'missing project',
      },
      t,
    );
    expect(steps.map((row) => row.id)).toEqual(['host', 'agent']);
    expect(steps[1]?.state).toBe('failed');
    expect(steps[1]?.meta).toBe('missing project');
  });

  it('keeps clone and worktree for Claude Code cloud while saying cloud on the agent step', () => {
    const steps = provisioningSteps(
      [
        step('host', 'done'),
        step('clone', 'done', 900),
        step('worktree', 'done', 200),
        step('agent', 'running'),
      ],
      { ...context, cloud: true, skipsCheckout: false },
      t,
    );
    expect(steps.map((row) => row.id)).toEqual(['host', 'clone', 'worktree', 'agent']);
    expect(steps[3]?.meta).toBe('sessions.provisioning.steps.agent.doingCloud');
  });
});

describe('startLine', () => {
  const line = (...steps: SessionStartStep[]) =>
    startLine(
      { task: null, retriedAt: null, steps, downloading: false, failure: null, settled: false },
      context,
      t,
    );

  it('says the step the host is on, and the next one between two', () => {
    expect(line(step('host', 'done'), step('clone', 'running'))).toBe(
      'sessions.provisioning.steps.clone.doing',
    );
    expect(line(step('host', 'done'), step('clone', 'pending'))).toBe(
      'sessions.provisioning.steps.clone.doing',
    );
  });

  // What breaks this: a chat that waits on a host that is away, or on a
  // download of minutes, and says neither.
  it('says that the host is away, and that a first clone is a download', () => {
    const away = startLine(undefined, { ...context, hostOffline: true }, t);
    expect(away).toBe('sessions.provisioning.steps.host.offline{"host":"studio"}');
    expect(line(step('host', 'done'), step('clone', 'running', null, true))).toBe(
      'sessions.provisioning.steps.clone.downloading',
    );
  });

  it('does not say an agent that failed to start is coming', () => {
    expect(line(step('worktree', 'done'), step('agent', 'failed'))).toBe(
      'sessions.provisioning.failed',
    );
  });

  // What breaks this: a line that empties, or goes back to a step, in the
  // seconds between the agent's launch and its first words.
  it('says the agent is coming up from its step on, once the start is over too', () => {
    const coming = 'sessions.provisioning.steps.agent.coming{"agent":"Claude Code"}';
    expect(line(step('worktree', 'done'), step('agent', 'running'))).toBe(coming);
    expect(line(step('worktree', 'done'), step('agent', 'done'))).toBe(coming);
  });
});
