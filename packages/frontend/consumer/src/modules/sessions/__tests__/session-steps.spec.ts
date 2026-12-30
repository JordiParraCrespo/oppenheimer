import { describe, expect, it } from 'vitest';
import {
  deriveSessionStartProgress,
  type SessionStartEntry,
  settlesStart,
  startedRecently,
  toStartEntry,
} from '../session-steps';

/**
 * The provisioning pane draws what the host said, and nothing it did not: a
 * step nobody reported is pending. These are the logs a start produces, from
 * the host receiving the frame to the agent being up, and the ways it fails.
 */

let seq = 0;
const step = (
  id: 'host' | 'clone' | 'worktree' | 'agent',
  status: 'running' | 'done',
  durationMs: number | null = null,
  download = false,
): SessionStartEntry => ({ seq: ++seq, kind: 'step', step: id, status, durationMs, download });
const started = (): SessionStartEntry => ({ seq: ++seq, kind: 'started' });
const failedEntry = (detail: string | null = null): SessionStartEntry => ({
  seq: ++seq,
  kind: 'failed',
  detail,
  code: null,
});
const states = (entries: SessionStartEntry[], failed = false) =>
  deriveSessionStartProgress(entries, { failed }).steps.map((s) => `${s.id}:${s.state}`);

describe('deriveSessionStartProgress', () => {
  it('draws nothing in hand before the host has said anything', () => {
    expect(states([])).toEqual([
      'host:pending',
      'clone:pending',
      'worktree:pending',
      'agent:pending',
    ]);
  });

  it('shows the step the host says it is on', () => {
    expect(states([step('host', 'running')])).toEqual([
      'host:running',
      'clone:pending',
      'worktree:pending',
      'agent:pending',
    ]);
    expect(
      states([step('host', 'running'), step('host', 'done'), step('clone', 'running')]),
    ).toEqual(['host:done', 'clone:running', 'worktree:pending', 'agent:pending']);
  });

  it('leaves the next step pending until the host reports it', () => {
    expect(states([step('host', 'done'), step('clone', 'running'), step('clone', 'done')])).toEqual(
      ['host:done', 'clone:done', 'worktree:pending', 'agent:pending'],
    );
  });

  it('keeps the duration the host measured, and only once the step landed', () => {
    const { steps } = deriveSessionStartProgress(
      [step('clone', 'running'), step('clone', 'done', 1340), step('worktree', 'running')],
      { failed: false },
    );
    expect(steps.find((s) => s.id === 'clone')?.durationMs).toBe(1340);
    expect(steps.find((s) => s.id === 'worktree')?.durationMs).toBeNull();
  });

  it('keeps going after the session started: that is the pane, before the clone', () => {
    // The row opens here; the start pane must not, or it shows a shell in a
    // directory with nothing in it while the clone is still running.
    const progress = deriveSessionStartProgress(
      [step('host', 'done'), started(), step('clone', 'running')],
      { failed: false },
    );
    expect(progress.steps.map((s) => `${s.id}:${s.state}`)).toEqual([
      'host:done',
      'clone:running',
      'worktree:pending',
      'agent:pending',
    ]);
    expect(progress.settled).toBe(false);
  });

  it('is all done and settled once the agent step landed', () => {
    const progress = deriveSessionStartProgress(
      [
        step('host', 'done'),
        started(),
        step('clone', 'done'),
        step('worktree', 'done'),
        step('agent', 'running'),
        step('agent', 'done', 40),
      ],
      { failed: false },
    );
    expect(progress.steps.every((s) => s.state === 'done')).toBe(true);
    expect(progress.settled).toBe(true);
  });

  it('is settled by the session starting on a runner that logs no steps', () => {
    const progress = deriveSessionStartProgress([started()], { failed: false });
    expect(progress.steps.every((s) => s.state === 'done')).toBe(true);
    expect(progress.settled).toBe(true);
  });

  it('says the host is downloading the repository while a first clone runs, and stops once settled', () => {
    const downloading = deriveSessionStartProgress(
      [step('host', 'done'), started(), step('clone', 'running', null, true)],
      { failed: false },
    );
    expect(downloading.downloading).toBe(true);
    expect(downloading.steps[1].download).toBe(true);

    // The checkout after a first download is slow too: still the same wait.
    const checkingOut = deriveSessionStartProgress(
      [
        step('clone', 'running', null, true),
        step('clone', 'done', 6000),
        step('worktree', 'running'),
      ],
      { failed: false },
    );
    expect(checkingOut.downloading).toBe(true);

    const up = deriveSessionStartProgress(
      [
        step('clone', 'running', null, true),
        step('clone', 'done', 6000),
        step('agent', 'done', 40),
      ],
      { failed: false },
    );
    expect(up.downloading).toBe(false);
  });

  it('does not say it is downloading a repository the host already had, or once the start failed', () => {
    expect(
      deriveSessionStartProgress([step('clone', 'running')], { failed: false }).downloading,
    ).toBe(false);
    expect(
      deriveSessionStartProgress([step('clone', 'running', null, true)], { failed: true })
        .downloading,
    ).toBe(false);
  });

  it('fails the step in hand and carries the host’s reason', () => {
    const progress = deriveSessionStartProgress(
      [step('host', 'done'), step('clone', 'running'), failedEntry('clone refused')],
      { failed: true },
    );
    expect(progress.steps.map((s) => `${s.id}:${s.state}`)).toEqual([
      'host:done',
      'clone:failed',
      'worktree:pending',
      'agent:pending',
    ]);
    expect(progress.failure).toEqual({ detail: 'clone refused', code: null });
    expect(progress.settled).toBe(true);
  });

  it('fails the step in hand from the row alone, and waits for the reason', () => {
    // The row turned failed a read before the log page with the reason did.
    const progress = deriveSessionStartProgress([step('host', 'done'), step('clone', 'running')], {
      failed: true,
    });
    expect(progress.steps[1].state).toBe('failed');
    expect(progress.failure).toBeNull();
    expect(progress.settled).toBe(false);
  });

  it('fails the host step when the start was refused before it was accepted', () => {
    expect(states([step('host', 'running'), failedEntry('tmux is missing')], true)[0]).toBe(
      'host:failed',
    );
  });

  it('starts the steps over from a retry, forgetting the attempt that failed', () => {
    // Regression: Try again kept drawing the old failure under the new attempt.
    const entries = [
      step('host', 'done', 5),
      step('agent', 'running'),
      failedEntry('not signed in'),
      { seq: ++seq, kind: 'retried', at: null } as SessionStartEntry,
      step('host', 'running'),
    ];
    const progress = deriveSessionStartProgress(entries, { failed: false });
    expect(progress.failure).toBeNull();
    expect(progress.settled).toBe(false);
    expect(states(entries)).toEqual([
      'host:running',
      'clone:pending',
      'worktree:pending',
      'agent:pending',
    ]);
  });

  it('reads a retry off the log the control plane writes', () => {
    const at = '2026-12-30T09:00:00.000Z';
    const retried = toStartEntry({
      seq: 9,
      kind: 'session.retry_requested',
      payload: {},
      occurredAt: at,
    }) as SessionStartEntry;
    expect(retried).toEqual({ seq: 9, kind: 'retried', at: new Date(at) });
    // The attempt's own time, so its clock does not count from the session's creation.
    const { retriedAt } = deriveSessionStartProgress([retried], { failed: false });
    expect(retriedAt).toEqual(new Date(at));
    const again = { ...retried, seq: 10, at: new Date('2026-12-30T10:00:00.000Z') };
    const up = [retried, again, { ...step('agent', 'done'), seq: 11 }] as SessionStartEntry[];
    expect(deriveSessionStartProgress(up, { failed: false })).toMatchObject({
      settled: true,
      retriedAt: new Date('2026-12-30T10:00:00.000Z'),
    });
  });

  // What breaks this: a pane left on the steps of a start that a restart ended.
  it('ends a start that was cut short with the restart that followed it', () => {
    const restarted = toStartEntry({ seq: 99, kind: 'session.restarted', payload: {} });
    if (!restarted) throw new Error('the restart was dropped');
    expect(settlesStart(restarted)).toBe(true);
    const cut = [step('host', 'done'), started(), step('clone', 'running')];
    expect(deriveSessionStartProgress(cut, { failed: false }).settled).toBe(false);
    expect(deriveSessionStartProgress([...cut, restarted], { failed: false }).settled).toBe(true);
  });

  // What breaks this: a chat that draws its start with nothing sent, or loses
  // it on Try again, whose log names the task once, before the first attempt.
  it('says what the session was started on, through a retry too', () => {
    const task = toStartEntry({
      seq: 0,
      kind: 'prompt.first',
      payload: { text: 'Fix the empty wallet', images: ['a.png', 'b.png'] },
    }) as SessionStartEntry;
    const sent = { text: 'Fix the empty wallet', files: 2 };
    expect(deriveSessionStartProgress([task], { failed: false }).task).toEqual(sent);
    const retried = [
      task,
      failedEntry(),
      { seq: ++seq, kind: 'retried', at: null } as SessionStartEntry,
    ];
    expect(deriveSessionStartProgress(retried, { failed: false }).task).toEqual(sent);
    const up = [task, step('agent', 'done')];
    expect(deriveSessionStartProgress(up, { failed: false }).task).toEqual(sent);
    expect(deriveSessionStartProgress([started()], { failed: false }).task).toBeNull();
  });

  it('reads the log in sequence order, not arrival order', () => {
    const running = step('clone', 'running');
    const done = step('clone', 'done', 10);
    expect(states([done, running])[1]).toBe('clone:done');
  });
});

describe('toStartEntry', () => {
  // What breaks this: a task sent with no file, dropped at the first read of the log.
  it('reads a task that names no files', () => {
    expect(toStartEntry({ seq: 0, kind: 'prompt.first', payload: { text: 'Fix it' } })).toEqual({
      seq: 0,
      kind: 'task',
      task: { text: 'Fix it', files: 0 },
    });
  });

  it('parses the runner’s payloads against the shared schema', () => {
    expect(
      toStartEntry({
        seq: 1,
        kind: 'session.step',
        payload: { step: 'clone', status: 'done', durationMs: 5 },
      }),
    ).toEqual({
      seq: 1,
      kind: 'step',
      step: 'clone',
      status: 'done',
      durationMs: 5,
      download: false,
    });
    expect(
      toStartEntry({ seq: 2, kind: 'session.failed', payload: { detail: ' no repo ' } }),
    ).toEqual({
      seq: 2,
      kind: 'failed',
      detail: 'no repo',
      code: null,
    });
  });

  it('reads the download flag a first clone carries', () => {
    expect(
      toStartEntry({
        seq: 1,
        kind: 'session.step',
        payload: { step: 'clone', status: 'running', download: true },
      }),
    ).toMatchObject({ step: 'clone', status: 'running', download: true });
  });

  it('drops a step the schema does not know, and every other kind', () => {
    expect(
      toStartEntry({ seq: 1, kind: 'session.step', payload: { step: 'warm', status: 'done' } }),
    ).toBeNull();
    expect(toStartEntry({ seq: 2, kind: 'agent.observed', payload: {} })).toBeNull();
  });

  it('knows which entry settles a start: the agent running, not a failure a retry may follow', () => {
    expect(
      settlesStart({
        seq: 1,
        kind: 'step',
        step: 'agent',
        status: 'done',
        durationMs: 1,
        download: false,
      }),
    ).toBe(true);
    expect(settlesStart({ seq: 1, kind: 'failed', detail: null, code: null })).toBe(false);
    expect(settlesStart({ seq: 1, kind: 'started' })).toBe(false);
    expect(
      settlesStart({
        seq: 1,
        kind: 'step',
        step: 'agent',
        status: 'running',
        durationMs: null,
        download: false,
      }),
    ).toBe(false);
    expect(
      settlesStart({
        seq: 1,
        kind: 'step',
        step: 'host',
        status: 'done',
        durationMs: 1,
        download: false,
      }),
    ).toBe(false);
  });
});

describe('startedRecently', () => {
  it('holds for two minutes from the create', () => {
    const session = { createdAt: new Date('2026-12-29T09:00:00Z') };
    expect(startedRecently(session, Date.parse('2026-12-29T09:01:59Z'))).toBe(true);
    expect(startedRecently(session, Date.parse('2026-12-29T09:02:00Z'))).toBe(false);
  });
});
